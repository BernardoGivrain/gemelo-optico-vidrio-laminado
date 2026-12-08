# Optical digital twin for automotive laminated glass

This submission contains Team 4's English technical report for Vitro, the modular browser simulator, the figures and the evidence needed to reproduce the new synthetic cases. The primary engineering outputs are selected-ray displacement, laminate optical path length and two screening indicators for secondary images.

## Start the simulator

Extract the full ZIP, open a terminal in the directory containing this README and run:

```sh
python -m http.server 8000
```

On Windows, `py -m http.server 8000` is also supported. Open <http://localhost:8000/simulator/> in a browser with WebGL enabled. The app runs JavaScript in the browser and loads its dependencies from the Internet. Python is only a convenient local file server for interactive use.

## Reproduce a result

1. At startup the windshield preset has six layers, a 4 × 4 ray grid and normalized wavelength 0.22. The mean optical path rounded to three decimals is **4.243 scene units**. The contour display totals 336 segments. With the full stack selected, the relative intensity peaks at **40,360.86 a.u.**.
2. Select **Import CAD** and load `evidence/parallel_plate.stl`. Select **Load layers or twin** and load `evidence/plate_30deg.json`. This restores a single ray at 30°, three homogeneous layers with indices 1.52 / 1.48 / 1.52 and prescribed thicknesses 2.10 / 0.76 / 2.10. The refraction panel gives **0.977** lateral shift and **7.955** laminate OPL. The STL unit is shown as **u**; the supplied fixture defines one unit as one millimetre.
3. Change yaw to 0°, 15°, 45° or 60° and compare with `evidence/angle_sweep.csv`. The first three thickness inputs are along the layer normal. The shift is perpendicular to the incident line, while the laminate OPL is the optical path between the first and last interfaces. The mean path display also includes the surrounding air.
4. Optionally load `evidence/layers.csv` to test a material change. That CSV intentionally changes the indices to 1.53 / 1.49 / 1.53. Use **Save twin** to save the new case. To restore a CAD case, load its original geometry as well as the JSON. For the original numerical benchmark, reload the plate JSON from step 2.

## Inputs, displays and exports

- Geometry inputs include parametric presets, binary STL and STEP/STP. The importer also accepts IGES/IGS. The original tests did not exercise IGES, and an ASCII STL failed. STL supplies no physical unit metadata.
- Material tables accept CSV or JSON. An example header is `layer,name,n,thickness_mm`. For a reconstructed laminate supply one row per layer. Presets support 2–24 layers. Legacy Spanish column names and version-1 twin JSON remain supported; the historical schema retains its original keys.
- Use the emitter and layer controls to set ray direction, indices, gradient, polarization and normalized wavelength. Ray coordinates, optical path, a three-dimensional scene, fitted contours and the through-thickness view update in the browser.
- In the Jones panel select the last layer for the complete stack. In the wave panel, the three selectors correspond to the full projected stack, the entrance region and the selected layer. Signed field and intensity have independent display scales.
- **Save twin** exports configuration and ray results. **Export arcs** exports fitted contour records. Record ghost thresholds, mean ghost power and maximum separation separately; these values are outside the saved twin schema. Use the supplied scripts to extract numerical map arrays.

## Files and provenance

| Location | Contents |
| --- | --- |
| `Optical_Twin_Final_Report.pdf` and `.tex` | Final report and editable LaTeX source. Open the source alongside the figures folder. |
| `simulator/index.html`, `simulator/css/`, `simulator/js/` | English HTML controls, styles and scripts. Shared state loads first. Startup executes after geometry, optics and UI functions. |
| `evidence/run_checks.py` | Generates the synthetic STL, exercises the simulator in Chromium, exports output arrays, computes analytical references and checks serialization. |
| `evidence/make_figures.py` | Replots the reported fields, Jones ellipses and historical ghosting figure; prints the two plane-wave benchmark amplitudes. |
| `evidence/preset.json`, `plate_30deg.json`, `parallel_plate.stl`, `layers.csv` | Reproducible fixture, default preset, reference state and example material input. |
| `evidence/field_*.csv`, `scope_peaks.csv`, `jones.csv`, `angle_sweep.csv` | Browser-run data. Field CSVs contain column and row indices from 0 to 51; coordinates along each axis run linearly from −1.1 to +1.1 scene units. |
| `evidence/partner_cases.csv` | Results transcribed from the original team study. Missing cells were unreported. These are simulations on the partner CAD. |
| `figures/` | Plots, actual synthetic browser rendering and two historical image crops from the team's diffraction slide. The partner STEP and raw CAD image arrays are not distributed here. |

**Repository:** <https://github.com/BernardoGivrain/gemelo-optico-vidrio-laminado>. The English submission is based on the team's modular working revision `b98adfb`. This package can be run independently of the online branch. The private partner CAD is handled through the team's private course submission.

## Automated checks and report compilation

The browser simulator has no Python dependency once served. To repeat the numerical checks and regenerate data and plots, run from the package root in a Python 3 environment:

```sh
python -m pip install playwright numpy matplotlib pillow
python -m playwright install chromium
python evidence/run_checks.py
python evidence/make_figures.py
```

The commands regenerate the synthetic fixture and overwrite the corresponding example outputs. The browser check needs network access to the JS dependencies. For a pre-existing Chromium build, set `OPTICS_BROWSER` to the executable path. For local dependency copies, `OPTICS_JS_CACHE` can point to a directory containing `three.min.js`, `OrbitControls.js`, `tailwind.js`, `math.min.js`, `occt-import-js.js` and its matching `occt-import-js.wasm`. The report's numerical rerun used headless Chromium with a software WebGL renderer and local copies of the browser assets. The Chrome/Edge timings in the report come from the original team study.

Compile with pdfLaTeX twice from the directory containing the report source. The same source and figures directory can be uploaded to Overleaf. These steps do not require the private CAD file.

```sh
pdflatex Optical_Twin_Final_Report.tex
pdflatex Optical_Twin_Final_Report.tex
```

## Dependencies and license references

| Browser dependency | Role | License and source |
| --- | --- | --- |
| Three.js r128 and OrbitControls | Interactive scene and camera controls | [MIT](https://github.com/mrdoob/three.js/blob/r128/LICENSE) |
| occt-import-js 0.0.22 | OpenCascade-based STEP/IGES mesh import (WebAssembly) | [LGPL-2.1, wrapper repository](https://github.com/kovacsv/occt-import-js) |
| Math.js 11.8.0 | User-defined surface equations | [Apache-2.0](https://github.com/josdejong/mathjs/blob/v11.8.0/LICENSE) |
| Tailwind CSS, unversioned Play CDN endpoint | Interface styles | [MIT](https://github.com/tailwindlabs/tailwindcss/blob/main/LICENSE) |

The inspected modular revision did not contain a project-level license file. The dependency licenses above apply to their respective components. The team should confirm the distribution terms for its code and the permission scope of any partner materials before public release.
