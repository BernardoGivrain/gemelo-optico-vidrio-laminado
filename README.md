# Gemelo óptico de vidrio laminado

Simulador web para explorar cómo la geometría de un vidrio laminado y el índice de refracción de sus capas afectan la propagación de la luz. La escena inicial es un parabrisas de seis capas en coordenadas normalizadas.

## Alcance del modelo

La aplicación parte de una superficie predefinida, una ecuación o una geometría CAD. Secciona la geometría, ajusta arcos circulares a los contornos y permite exportar los arcos en JSON. Sobre esa geometría calcula trayectorias de rayos en un medio de índice variable, polarización mediante matrices de Jones y difracción. El ajuste de arcos usa puntos de la geometría de entrada. Reconstruir las interfaces a partir de mediciones experimentales de espesor e índice sigue siendo una etapa pendiente del reto.


El proyecto carga Tailwind CSS, Three.js, OrbitControls, Math.js y occt-import-js desde servicios externos y requiere conexión a Internet. No requiere compilación ni instalación de paquetes de JavaScript.
