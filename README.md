# Optical Twin for Laminated Glass

Optical Twin is a browser-based simulator for exploring how light travels through laminated glass. Start with a windshield preset or import your own CAD geometry. Change the layer thicknesses, refractive indices or illumination angle to see how they affect the transmitted ray and the predicted secondary image.

## Quick start

Use a browser with WebGL enabled and an internet connection to load the JavaScript libraries. From the folder containing this README, start a local web server with Python 3:

```sh
python -m http.server 8000
```

On Windows, you can also use `py -m http.server 8000`. Open <http://localhost:8000/simulator/>. The simulator starts with a six-layer windshield and a 4 × 4 ray grid. Change the emitter angle to see the ray paths update.

## Try a three-layer laminate

1. Select **Import CAD** and open [parallel_plate.stl](evidence/parallel_plate.stl).
2. Select **Load layers or twin** and open [plate_30deg.json](evidence/plate_30deg.json). This sets up a single ray at 30° through two glass layers and a PVB interlayer.
3. In the refraction panel, look for a lateral displacement of **0.977 u** and a laminate optical path of **7.955 u**. STL files carry no units. For this example, one file unit (`u`) equals one millimetre.
4. Change **Yaw** to 45°. The lateral displacement should increase to **1.654 u**.

## Load your own model

Use **Import CAD** for STEP/STP or binary STL files. The importer also accepts IGES/IGS. For a thin solid, choose **Proportional to CAD thickness** to divide its measured thickness among the layers, or **Prescribed thicknesses from outer face** to use the thicknesses you enter.

Use **Load layers or twin** to import a CSV or JSON layer table. Supply one row per layer, ordered from outer glass to inner glass. For example:

```csv
layer,name,n,thickness_mm
1,Outer glass,1.52,2.10
2,PVB,1.48,0.76
3,Inner glass,1.52,2.10
```

## Read the results

| View | What to look for |
| --- | --- |
| Refraction | Lateral displacement is the offset from the incident ray line. Laminate optical path covers the glass and interlayer. The mean path in the 3D view also includes air. |
| Polarization | The ellipse traces the tip of the electric field vector after the selected layer. Select the last layer to see the output of the complete stack. |
| Diffraction | Choose the full stack, entry region or active layer. Intensity shows relative brightness in arbitrary units. The signed field map shows the wave at the selected phase. |
| Ghosting | Compare the estimated ghost-to-primary power ratio (%) and maximum angular separation (arcmin) against the thresholds you set. |

## Save and reopen a case

Select **Save twin** to download the configuration and ray results as JSON. To reopen a CAD case, import the same geometry and load the saved JSON with **Load layers or twin**. Keep the CAD file with the JSON. Record ghosting thresholds and results separately if you need them later. **Export arcs** downloads the fitted section contours as a separate JSON file.

## Browser dependencies

| Library | Used for | License |
| --- | --- | --- |
| Three.js r128 and OrbitControls | 3D rendering and camera controls | [MIT](https://github.com/mrdoob/three.js/blob/r128/LICENSE) |
| occt-import-js 0.0.22 | STEP and IGES import | [LGPL-2.1](https://github.com/kovacsv/occt-import-js) |
| Math.js 11.8.0 | Custom surface equations | [Apache-2.0](https://github.com/josdejong/mathjs/blob/v11.8.0/LICENSE) |
| Tailwind CSS | Interface styles | [MIT](https://github.com/tailwindlabs/tailwindcss/blob/main/LICENSE) |
