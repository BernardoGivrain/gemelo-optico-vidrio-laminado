// ============================================================================
// 10. LOOP DE ANIMACIÓN PRINCIPAL
// ============================================================================
function animate() {
  requestAnimationFrame(animate);
  controls.update();

  if (STATE.isPlaying) {
    STATE.time = (STATE.time + 0.08) % (Math.PI * 2);
    document.getElementById('timeSlider').value = STATE.time;
    document.getElementById('timeVal').textContent = STATE.time.toFixed(2);
    drawPolarizationEllipse();
    computeAndRenderDiffraction();
  }

  renderer.render(scene, camera);
}

// Inicialización
initLayersConfig(STATE.numLayers);
updateWavelengthIndicator();
loadPresetGeometry('windshield');
animate();
