/* Resin Studio science kernel. No external dependencies; all times are seconds. */
(function (root) {
  'use strict';

  const spec = Object.freeze({
    product: 'Purolite C104Plus',
    source: 'C104PLUS.pdf，产品数据表，2026-11-10，第 1–2 页',
    polymer: '多孔交联聚丙烯酸',
    functionalGroup: '羧酸 –COOH',
    ionicForm: 'H⁺ 型',
    capacityMinEqL: 4.7,
    particleSizeUm: Object.freeze([300, 1600]),
    undersizeMaxPercent: 1,
    moistureRetentionPercent: Object.freeze([45, 55]),
    specificGravity: 1.19,
    shippingWeightGL: Object.freeze([740, 780]),
    temperatureMaxC: 120,
    swellingCaOperatingPercent: 7,
    swellingCaMaxPercent: 20,
    swellingNaMaxPercent: 60,
    serviceFlowBVH: Object.freeze([10, 40]),
    backwashExpansionPercent: Object.freeze([50, 70]),
    backwashMinutes: Object.freeze([10, 15]),
    firstBackwashMinutes: 30,
    notes: Object.freeze([
      '含水率不是孔隙率；数据表未提供孔隙率、孔径、交联剂身份或比例。',
      '4.7 eq/L 为最低总容量，按湿态树脂床体积口径；不等于每升单颗粒几何体积的容量。',
      '数据表没有 pKa、扩散系数、选择性常数、弹性模量、DFT 结果或 SEM 定量分析。',
      'H⁺→Ca²⁺ / Na⁺ 溶胀数据是体积变化；线尺寸比例为 (1 + ΔV/V)^(1/3)。'
    ])
  });

  function finite(name, value) {
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new TypeError(name + ' must be finite');
    return value;
  }
  function positive(name, value) {
    finite(name, value);
    if (value <= 0) throw new RangeError(name + ' must be positive');
    return value;
  }
  function nonnegative(name, value) {
    finite(name, value);
    if (value < 0) throw new RangeError(name + ' must be nonnegative');
    return value;
  }
  const clamp01 = value => Math.max(0, Math.min(1, value));

  // Complementary error function, maximum absolute error about 1.2e-7.
  // Its positive-argument form avoids cancellation in the near-zero tail.
  function erfc(x) {
    if (x === 0) return 1;
    const z = Math.abs(x);
    const t = 1 / (1 + z / 2);
    const y = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t *
      (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t *
      (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t *
      (-0.82215223 + t * 0.17087277)))))))));
    return x < 0 ? 2 - y : y;
  }

  function meanUptake(fo) {
    if (fo <= 0) return 0;
    // Jacobi transformed short-time solution; omitted terms < 1e-15 here.
    if (fo < 0.03) return clamp01(6 * Math.sqrt(fo / Math.PI) - 3 * fo);
    let sum = 0;
    for (let n = 1; n <= 128; n++) {
      const term = Math.exp(-Math.PI * Math.PI * n * n * fo) / (n * n);
      sum += term;
      if (term < 1e-17) break;
    }
    return clamp01(1 - 6 * sum / (Math.PI * Math.PI));
  }

  function radialConcentration(x, fo) {
    if (x >= 1) return 1; // Prescribed surface reservoir, including t = 0+.
    if (fo <= 0) return 0;
    if (fo < 0.03) {
      // Method-of-images form converges quickly at very short times, where
      // Fourier truncation otherwise produces Gibbs ripples and negative c.
      const s = Math.sqrt(fo);
      if (x === 0) {
        let sum = 0;
        for (let n = 0; n < 12; n++) {
          const a = 2 * n + 1;
          const term = Math.exp(-a * a / (4 * fo));
          sum += term;
          if (term < 1e-18) break;
        }
        return clamp01(2 * sum / Math.sqrt(Math.PI * fo));
      }
      let sum = 0;
      for (let n = 0; n < 12; n++) {
        const a = 2 * n + 1;
        const term = erfc((a - x) / (2 * s)) - erfc((a + x) / (2 * s));
        sum += term;
        if (Math.abs(term) < 1e-17) break;
      }
      return clamp01(sum / x);
    }
    let sum = 0;
    for (let n = 1; n <= 128; n++) {
      const decay = Math.exp(-Math.PI * Math.PI * n * n * fo);
      const sign = n % 2 ? -1 : 1;
      sum += sign * decay * (x === 0 ? 1 : Math.sin(n * Math.PI * x) / (n * Math.PI * x));
      if (decay < 1e-17) break;
    }
    return clamp01(1 + 2 * sum);
  }

  function dimensionlessTimeAt(fraction) {
    let low = 0, high = 2;
    for (let n = 0; n < 80; n++) {
      const mid = (low + high) / 2;
      if (meanUptake(mid) < fraction) low = mid;
      else high = mid;
    }
    return (low + high) / 2;
  }
  const FO50 = dimensionlessTimeAt(0.5);
  const FO90 = dimensionlessTimeAt(0.9);

  /** Constant-D Fick diffusion in a sphere, initially c=0, c(R,t)=1.
   * concentration is normalized concentration, NOT a computed ion exchange
   * occupancy or a Nernst–Planck result. D_eff must be fitted independently.
   */
  function diffusion(options = {}) {
    const { diameterUm = 700, diffusivity = 1e-11, timeSeconds = 300, radialSamples = 81 } = options;
    positive('diameterUm', diameterUm);
    positive('diffusivity', diffusivity);
    nonnegative('timeSeconds', timeSeconds);
    if (!Number.isInteger(radialSamples) || radialSamples < 3 || radialSamples > 10001) {
      throw new RangeError('radialSamples must be an integer between 3 and 10001');
    }
    const radiusM = diameterUm * 0.5e-6;
    const characteristicTime = radiusM * radiusM / diffusivity;
    const fo = timeSeconds / characteristicTime;
    const radius = Array.from({ length: radialSamples }, (_, i) => i / (radialSamples - 1));
    return {
      radius,
      concentration: radius.map(x => radialConcentration(x, fo)),
      uptake: meanUptake(fo),
      fo,
      t50: FO50 * characteristicTime,
      t90: FO90 * characteristicTime,
      radiusM,
      source: '球形 Fick 解析解；D_eff 为用户设定，未经 C104Plus 实测标定',
      assumptions: '初始内部浓度为零；外表面浓度恒定；中心无通量；均匀、各向同性、恒定有效扩散系数；未耦合液膜、电迁移或吸附反应。'
    };
  }

  /** Decoupled educational equilibrium and packed-bed estimate. */
  function equilibrium(options = {}) {
    const { pH = 7, pKa = 5, concentrationMm = 2.5, affinity = 1,
      capacityEqL = spec.capacityMinEqL, temperatureC = 25, diameterUm = 700,
      bedVoidage = 0.4, velocityMh = 20 } = options;
    finite('pH', pH); finite('pKa', pKa);
    nonnegative('concentrationMm', concentrationMm);
    nonnegative('affinity', affinity);
    nonnegative('capacityEqL', capacityEqL);
    finite('temperatureC', temperatureC);
    if (temperatureC <= -133.15) throw new RangeError('temperatureC outside water viscosity correlation domain');
    positive('diameterUm', diameterUm);
    finite('bedVoidage', bedVoidage);
    if (bedVoidage <= 0 || bedVoidage >= 1) throw new RangeError('bedVoidage must be between 0 and 1');
    nonnegative('velocityMh', velocityMh);

    const alpha = 1 / (1 + Math.pow(10, Math.max(-300, Math.min(300, pKa - pH))));
    const kc = affinity * concentrationMm;
    const occupancy = kc === Infinity ? 1 : kc / (1 + kc);
    const loadingEqL = capacityEqL * alpha * occupancy;
    const viscosityPaS = 2.414e-5 * Math.pow(10, 247.8 / (temperatureC + 133.15));
    const velocityMS = velocityMh / 3600;
    const d = diameterUm * 1e-6;
    const eps3 = Math.pow(bedVoidage, 3);
    const viscousPaM = 150 * viscosityPaS * Math.pow(1 - bedVoidage, 2) * velocityMS / (eps3 * d * d);
    const inertialPaM = 1.75 * 1000 * (1 - bedVoidage) * velocityMS * velocityMS / (eps3 * d);
    const checks = [
      { label: '产品粒径', status: diameterUm >= 300 && diameterUm <= 1600 ? 'pass' : 'warning',
        value: diameterUm + ' μm；数据表范围 300–1600 μm', source: '产品数据表' },
      { label: '产品温度上限', status: temperatureC <= 120 ? 'pass' : 'fail',
        value: temperatureC + ' °C；数据表上限 120 °C', source: '产品数据表；不代表该温度下水力模型已验证' },
      { label: '水黏度近似', status: temperatureC >= 0 && temperatureC <= 100 ? 'pass' : 'warning',
        value: '当前 ' + temperatureC + ' °C；本水黏度近似的使用范围为 0–100 °C', source: '经验水黏度关联；密度取 1000 kg/m³' },
      { label: '羧基解离', status: 'assumption',
        value: 'pKa = ' + pKa + '；解离比例 ' + (alpha * 100).toFixed(1) + '%',
        source: 'Henderson–Hasselbalch 近似；pKa 为用户假设，不是产品工作窗口' },
      { label: '表观平衡负载', status: 'assumption',
        value: loadingEqL.toFixed(3) + ' eq/L；K = ' + affinity + ' mM⁻¹',
        source: '独立位点 Langmuir 示意，未求解多离子竞争、Donnan 或物料/电荷耦合平衡' },
      { label: '床层空隙率', status: 'assumption',
        value: bedVoidage.toFixed(2), source: '用户假设；不是产品含水率，也不是颗粒内部孔隙率' },
      { label: '空塔线速度', status: 'assumption',
        value: velocityMh + ' m/h；需床高 L 才可换算 BV/h = v/L',
        source: '用户设定；产品数据表服务流速为 10–40 BV/h，不能直接与 m/h 比较' }
    ];
    return {
      alpha, occupancy, loadingEqL,
      pressureDropKPaM: (viscousPaM + inertialPaM) / 1000,
      viscousKPaM: viscousPaM / 1000,
      inertialKPaM: inertialPaM / 1000,
      viscosityPaS, checks,
      source: 'pKa / K / 床空隙率为假设；容量和粒径范围来自产品数据表',
      assumptions: '均匀球床 Ergun 估计；水密度 1000 kg/m³。负载为 alpha×Q×KC/(1+KC)，仅作参数敏感性演示。Ca²⁺ 的 mol/L 负载需将 eq/L 除以 2。'
    };
  }

  function dftInput(route = 'paa') {
    const normalized = String(route).toLowerCase();
    const isPS = ['ps', 'styrene', 'polystyrene', 'so3', '苯乙烯'].includes(normalized);
    const isPAA = ['paa', 'aa', 'acrylic', 'cooh', 'c104plus', '丙烯酸'].includes(normalized);
    if (!isPS && !isPAA) throw new RangeError('Unknown route: choose paa or ps');
    const name = isPS ? 'Benzenesulfonic acid C6H6O3S; sulfonated-polystyrene fragment illustration'
      : 'Acetic acid C2H4O2; local carboxylic-acid fragment illustration';
    const geometry = isPS ? [
      'C   1.397000   0.000000   0.000000',
      'C   0.698500   1.209837   0.000000',
      'C  -0.698500   1.209837   0.000000',
      'C  -1.397000   0.000000   0.000000',
      'C  -0.698500  -1.209837   0.000000',
      'C   0.698500  -1.209837   0.000000',
      'H   1.238500   2.145145   0.000000',
      'H  -1.238500   2.145145   0.000000',
      'H  -2.477000   0.000000   0.000000',
      'H  -1.238500  -2.145145   0.000000',
      'H   1.238500  -2.145145   0.000000',
      'S   3.157000   0.000000   0.000000',
      'O   3.650000   1.200000   0.700000',
      'O   3.650000  -1.200000   0.700000',
      'O   3.650000   0.000000  -1.490000',
      'H   4.600000   0.000000  -1.500000'
    ] : [
      'C  -1.500000   0.000000   0.000000',
      'C   0.000000   0.000000   0.000000',
      'O   0.620000   1.062000   0.000000',
      'O   0.650000  -1.150000   0.000000',
      'H   1.610000  -1.090000   0.000000',
      'H  -1.864000   1.028000   0.000000',
      'H  -1.864000  -0.514000   0.890000',
      'H  -1.864000  -0.514000  -0.890000'
    ];
    return [
      '# ORCA example input: ' + name,
      '# Neutral singlet, unoptimized starting geometry in angstrom.',
      '# No quantum calculation has been executed by Resin Studio.',
      '# This molecule is not the actual crosslinked polymer or hydrated resin.',
      '# Inspect SCF/geometry convergence and imaginary frequencies after running.',
      '# pKa requires acid/base free-energy cycles; binding requires separate',
      '# fragments, ion states, solvation and a consistent standard-state treatment.',
      '! B3LYP D3BJ def2-SVP TightSCF Opt Freq CPCM(Water)',
      '%maxcore 1000',
      '%pal nprocs 2 end',
      '%scf MaxIter 250 end',
      '* xyz 0 1',
      ...geometry,
      '*',
      ''
    ].join('\n');
  }

  const api = Object.freeze({ spec, diffusion, equilibrium, dftInput });
  root.ResinScience = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
