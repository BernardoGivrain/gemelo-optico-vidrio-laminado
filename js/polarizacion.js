// ============================================================================
// 6. POLARIZACIÓN VECTORIAL POR CAPA (CÁLCULO DE MATRICES DE JONES EN CASCADA)
// ============================================================================
function cMul(ar, ai, br, bi) {
  return [ar * br - ai * bi, ar * bi + ai * br];
}

function getEmitterJonesVector() {
  const s = 1 / Math.SQRT2;
  switch (STATE.emitter.pol) {
    case 'horiz': return { Ex_re: 1, Ex_im: 0, Ey_re: 0, Ey_im: 0 };
    case 'vert':  return { Ex_re: 0, Ex_im: 0, Ey_re: 1, Ey_im: 0 };
    case 'rcp':   return { Ex_re: s, Ex_im: 0, Ey_re: 0, Ey_im: -s };
    default:      return { Ex_re: s, Ex_im: 0, Ey_re: s, Ey_im: 0 };
  }
}

function applyLayerJonesMatrix(J_in, layer) {
  const psi = THREE.MathUtils.degToRad(layer.polAngle);
  const delta = THREE.MathUtils.degToRad(layer.polPhase);
  const atten = layer.polRatio;
  const c = Math.cos(psi), s = Math.sin(psi);

  if (layer.polType === 'linear') {
    const projRe = c * J_in.Ex_re + s * J_in.Ey_re;
    const projIm = c * J_in.Ex_im + s * J_in.Ey_im;
    return {
      Ex_re: c * projRe,
      Ex_im: c * projIm,
      Ey_re: s * projRe,
      Ey_im: s * projIm
    };
  }

  if (layer.polType === 'circularR' || layer.polType === 'circularL') {
    const sign = layer.polType === 'circularR' ? -1 : 1;
    const inv2 = 0.5;
    const dotRe = inv2 * (J_in.Ex_re + sign * J_in.Ey_im);
    const dotIm = inv2 * (J_in.Ex_im - sign * J_in.Ey_re);
    return {
      Ex_re: dotRe,
      Ex_im: dotIm,
      Ey_re: -sign * dotIm,
      Ey_im: sign * dotRe
    };
  }

  const u_re = c * J_in.Ex_re + s * J_in.Ey_re;
  const u_im = c * J_in.Ex_im + s * J_in.Ey_im;
  const v_re = -s * J_in.Ex_re + c * J_in.Ey_re;
  const v_im = -s * J_in.Ex_im + c * J_in.Ey_im;

  const phaseR = Math.cos(delta) * atten;
  const phaseI = Math.sin(delta) * atten;
  const [vp_re, vp_im] = cMul(v_re, v_im, phaseR, phaseI);

  return {
    Ex_re: c * u_re - s * vp_re,
    Ex_im: c * u_im - s * vp_im,
    Ey_re: s * u_re + c * vp_re,
    Ey_im: s * u_im + c * vp_im
  };
}

function getCascadedJonesState(upToLayerIdx) {
  let J = getEmitterJonesVector();
  for (let i = 0; i <= upToLayerIdx && i < STATE.layers.length; i++) {
    J = applyLayerJonesMatrix(J, STATE.layers[i]);
  }
  return J;
}

function drawPolarizationEllipse() {
  const canvas = document.getElementById('polCanvas');
  const ctx = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(w / 2, 0); ctx.lineTo(w / 2, h);
  ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2);
  ctx.stroke();

  const layer = STATE.layers[STATE.activeLayerIdx];
  if (!layer) return;

  const J_in = getEmitterJonesVector();
  const I_in = J_in.Ex_re ** 2 + J_in.Ex_im ** 2 + J_in.Ey_re ** 2 + J_in.Ey_im ** 2;
  const J = getCascadedJonesState(STATE.activeLayerIdx);
  const I_out = J.Ex_re ** 2 + J.Ex_im ** 2 + J.Ey_re ** 2 + J.Ey_im ** 2;
  const transmittance = I_in > 0 ? (I_out / I_in) : 0;

  const S3 = 2 * (J.Ex_re * J.Ey_im - J.Ex_im * J.Ey_re);
  let handLabel = 'Lineal';
  if (Math.abs(S3) > 0.08 * I_out) {
    handLabel = S3 > 0 ? 'Levógira (CCW)' : 'Dextrógira (CW)';
  }

  document.getElementById('polStateLabel').textContent = `${layer.polType.toUpperCase()} (${layer.polAngle}°)`;
  document.getElementById('jonesEx').textContent = `${J.Ex_re.toFixed(2)}${J.Ex_im >= 0 ? '+' : '-'}${Math.abs(J.Ex_im).toFixed(2)}i`;
  document.getElementById('jonesEy').textContent = `${J.Ey_re.toFixed(2)}${J.Ey_im >= 0 ? '+' : '-'}${Math.abs(J.Ey_im).toFixed(2)}i`;
  document.getElementById('polHandedness').textContent = handLabel;
  document.getElementById('polTransVal').textContent = `${Math.round(transmittance * 100)}%`;

  const R = w * 0.40;
  ctx.strokeStyle = '#c084fc';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = 0; i <= 100; i++) {
    const wt = (i / 100) * Math.PI * 2;
    const ex = J.Ex_re * Math.cos(wt) + J.Ex_im * Math.sin(wt);
    const ey = J.Ey_re * Math.cos(wt) + J.Ey_im * Math.sin(wt);
    const px = w / 2 + ex * R;
    const py = h / 2 - ey * R;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();

  const exNow = J.Ex_re * Math.cos(STATE.time) + J.Ex_im * Math.sin(STATE.time);
  const eyNow = J.Ey_re * Math.cos(STATE.time) + J.Ey_im * Math.sin(STATE.time);
  const tipX = w / 2 + exNow * R;
  const tipY = h / 2 - eyNow * R;

  ctx.strokeStyle = '#38bdf8';
  ctx.beginPath();
  ctx.moveTo(w / 2, h / 2);
  ctx.lineTo(tipX, tipY);
  ctx.stroke();

  ctx.fillStyle = '#38bdf8';
  ctx.beginPath();
  ctx.arc(tipX, tipY, 3, 0, Math.PI * 2);
  ctx.fill();
}

