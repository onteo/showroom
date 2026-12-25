# Showroom

[Open the interactive 3D car showroom](https://jeantimex.github.io/showroom/) · [Add a car](#add-a-car) · [Embed the viewer](#embed-the-viewer) · [Rendering guide](#how-the-renderer-works)

**[MIT engine](LICENSE)** · [Demo asset licenses](ASSETS.md) · [Third-party notices](THIRD_PARTY_NOTICES.md)

![Arancio Argos orange Aventador LP 700-4 in Alpine Hall](docs/aventador-alpine.jpg)

Showroom is a real-time car viewer built with Three.js, WebGL 2 and Vite. Drag to orbit, pinch or scroll to zoom, and use the vertical swatches to compare finishes. The car stays in place while you change the room or toggle the vehicle lights.

[Open the Aventador in Alpine Hall](https://jeantimex.github.io/showroom/?car=aventador&hall=alpine). Switch between **Arancio Argos** and **Rosso Mars** without moving the camera. Then switch to Light Tunnel and watch how the same hood bends the neon reflections.

<details>
<summary>See the rear of the Aventador in Rosso Mars</summary>

![Rosso Mars red Aventador LP 700-4 from the rear three-quarter angle in Alpine Hall](docs/aventador-rosso-mars.jpg)

</details>

## Car wash mode

[Play the wash game](https://onteo.github.io/showroom/). This branch turns the showroom into a wash bay. Every car arrives dirty in every hall. Press and hold on the car to spray, and drag on the room to orbit as before.

A wash always runs in four stages. Each stage fixes the tool in the hand and unlocks the next one when its work is done on the body: loose dirt washed off, lather built up, lather and film rinsed away, water blown off. A quick swipe only thins the dirt, so a panel needs a steady pass. The hint line names what the current stage measures and shows it as a percentage. A ring and a dot mark where the jet lands and how wide it is there.

| Stage     | Tool  | What it does                                                     |
| --------- | ----- | ---------------------------------------------------------------- |
| Ön yıkama | Water | Knocks off loose mud. A thin road film stays on the paint.       |
| Köpük     | Foam  | Covers the panels in lather. Only soaped areas rinse completely. |
| Durulama  | Water | Carries the lather and the loosened film away.                   |
| Kurulama  | Air   | Blows the water off. The car is done when it is clean and dry.   |

`Q` steps back to an earlier stage and `E` returns to the newest one. The droplet button in the toolbar switches wash mode off and returns the plain showroom. Add `?wash=0` to a URL for the same result. Capture URLs used by the visual tests never load the wash layer.

The stage selector has three looks while its design is being chosen: `?ui=a` (glass capsule, the default), `?ui=b` (card row) and `?ui=c` (thin HUD).

### How it is built

Dirt, foam and water live in a voxel volume around the car ([showroom/wash/dirt.js](showroom/wash/dirt.js)), so no model needs wash-specific UVs and new vehicles work without changes. The volume also answers the pointer ray, which avoids a triangle raycast on million-triangle cars. The hand-held gun is drawn over the scene with its own lens ([showroom/wash/wash.js](showroom/wash/wash.js)). Its model, including the gloved hand, is built from [tools/wash/washer-gun.pipe](tools/wash/washer-gun.pipe) with [Bob](https://github.com/Bndrwe/bob):

```sh
bob eval --scene --out public/wash/gun.glb tools/wash/washer-gun.pipe
```

Wash mode adds these on top of the showroom renderer:

- Procedural dirt, lather and water beads that also bend the surface normal and change roughness per pixel.
- Run-off on the floor. Water that misses the car or drips off it fills a floor map, levels out and creeps away from the car. It carries the dirt it loosened, so the first puddles are brown. Wet slabs turn into sharp planar mirrors.
- Mist. Part of the jet atomises on impact and hangs in the room light for a few seconds.
- Light scattering inside the lather with a brighter rim along the silhouette, and a soft sheen on the rubber glove.
- A shadow-casting key light on the gun, with the hall capture as fill.
- The ACES filmic curve in place of the studio curve. Plain showroom mode keeps the original grade.

Embedded viewers opt in with `createShowroom(canvas, { vehicle, washable: true, washAssets: '/wash/' })` and read progress from `onWash`.

## Explore the collection

| Vehicle                         | View                                                                             | What to look for                                                          |
| ------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Bugatti Chiron Super Sport 300+ | [Alpine Hall](https://jeantimex.github.io/showroom/?car=bugatti&hall=alpine)     | Carbon weave and the change in reflections around the front fenders       |
| Lamborghini Aventador LP 700-4  | [Alpine Hall](https://jeantimex.github.io/showroom/?car=aventador&hall=alpine)   | Skylight reflections, tire contact and shadows beneath the front splitter |
| Lamborghini Centenario Roadster | [Oak Rotunda](https://jeantimex.github.io/showroom/?car=centenario&hall=rotunda) | Warm rings of light sweeping over blue paint                              |
| Ferrari SF-26                   | [Alpine Hall](https://jeantimex.github.io/showroom/?car=sf26&hall=alpine)        | Open cockpit, slick tyres and selectable paint beneath the racing decals  |
| Tesla Model Y Performance       | [Light Tunnel](https://jeantimex.github.io/showroom/?car=model-y&hall=vector)    | Follow the neon reflections across adjacent panels                        |

![Ferrari SF-26 cockpit and front wing seen from above in Alpine Hall](docs/sf26-alpine.jpg)

![Aventador in Profile view with the music spectrum below the paint name and the music switch beside the headlights](docs/showroom-controls.jpg)

Each hall has its own looping soundtrack. Music starts automatically when the browser permits it, or on your first interaction. Use **Hall music** beside the headlights to fade it out or back in. The bars under the paint name follow the music. Switching cars keeps the track playing.

Use **Detail** to inspect the lamps or **Roof** to look straight down. The sliders button opens the rendering controls. Toggle one effect at a time with the camera stationary to see what it contributes. Add `#roof` to a shared URL to open the top view.

Switching vehicles preserves the camera position, orbit target and zoom. Press a camera preset again to frame the new model to its own dimensions. The page keeps up to five prepared vehicles in memory, including the current car, or two on coarse-pointer devices and browsers reporting 4 GB of memory or less. Revisiting a cached car skips downloading and preparing its meshes. Reloading the page clears the cache.

### Keyboard controls

| Keys                         | Action                                                                     |
| ---------------------------- | -------------------------------------------------------------------------- |
| `1` through `5`              | Overview, profile, rear three-quarter, detail, roof                        |
| `6` through `0`              | Front wheel, straight back, straight front, opposite side, high angle      |
| Left / Right, Up / Down      | Orbit horizontally or tilt the camera. Hold two arrows to move diagonally. |
| `[` and `]`                  | Zoom in and out. Tap for a step or hold for continuous zoom.               |
| `V`, `R` or `C` then a digit | Select a vehicle, room or paint color in menu order, starting at 1.        |

Press the digit within 1.5 seconds of the letter. For example, `V1`, `R3`, `C2` selects the first car, third room and second swatch. The **More camera views** button beside **Roof** opens the five additional angles on touchscreens.

### Chiron render gallery

Open the [interactive Chiron](https://jeantimex.github.io/showroom/?car=bugatti&hall=alpine) or [set up the local model](#run-the-chiron-locally). Compare the same car in [Underground Garage](https://jeantimex.github.io/showroom/?car=bugatti&hall=garage) or [export the garage locally](#run-underground-garage-locally). These stills show [vasu30122009's model and scene](https://www.cgtrader.com/free-3d-models/car/sport-car/bugatti-chiron-super-sports-300) with adapted materials, lighting and baked occlusion. See [asset terms](ASSETS.md).

![Side view of the Chiron under the skylights in Alpine Hall](docs/chiron-alpine.jpg)
![Chiron under fluorescent tubes in the Underground Garage](docs/chiron-garage.jpg)
![Chiron headlamp glass and grille](docs/chiron-lamps.jpg)

## Run locally

Use Node.js 24, npm and a WebGL 2 browser. The automated browser tests and documentation captures use an installed copy of Google Chrome.

```sh
npm ci
npm run dev
```

Open the address printed by Vite. At startup, `npm run dev` detects complete Chiron and Underground Garage exports in `local-assets/` independently. Restart Vite after adding files. The standard production build still omits both. The [local GLB preview](http://localhost:5173/embed.html) accepts a self-contained model from your computer. For a production preview, run `npm run build` followed by `npm run preview`.

### Run the Chiron locally

The current source tree and npm package omit the Chiron binaries. A standard checkout opens the Aventador. To run the Chiron, obtain your own copy from [vasu30122009 on CGTrader](https://www.cgtrader.com/free-3d-models/car/sport-car/bugatti-chiron-super-sports-300). Check the [license and reuse notes](ASSETS.md) before downloading or publishing.

1. Sign in to CGTrader and download the **Underground Garage Scene** Blender file and **textures.zip**. The Blender file contains the car in its own collection. The separate FBX is unnecessary. Keep the downloads outside the repository.
2. Install Blender 5.2, Python 3.12 and Node.js 24. Run the following from the project root. These PowerShell commands use the filenames from the download. Adjust the paths to match your machine.
3. The exporter reads the car collection only. Pass the folder containing `Badge_diff.png` and `Carbon_Fiber_001_basecolor.jpg` directly. Bake the matching occlusion file after exporting.

```powershell
npm ci
$downloads = Join-Path $HOME 'Downloads'
$scene = Join-Path $downloads 'uploads_files_4478463_Underground+Garage+Scene.blend'
$blender = 'C:\Program Files\Blender Foundation\Blender 5.2\blender.exe'
$out = Join-Path $PWD 'local-assets/models'
New-Item -ItemType Directory -Force -Path $out | Out-Null
Expand-Archive -LiteralPath "$downloads/textures.zip" -DestinationPath "$PWD/local-assets/source"
& $blender -b --factory-startup --disable-autoexec $scene --python-exit-code 1 -P tools/export-bugatti.py -- "$PWD/local-assets/source/textures" "$out/bugatti.glb"
if ($LASTEXITCODE) { throw 'Chiron export failed' }
python -m venv .venv
$env:PYTHON = "$PWD/.venv/Scripts/python.exe"
& $env:PYTHON -m pip install numpy embreex
node tools/bake.mjs "$out/bugatti.glb" "$out/bugatti.ao"
if ($LASTEXITCODE) { throw 'Occlusion bake failed' }
npm run dev:local
```

On macOS or Linux, use the same Blender arguments with absolute paths. Activate a Python virtual environment with numpy and embreex installed and run the same Node bake command. The baker uses python on PATH unless PYTHON is set.

Open the Vite URL with `?car=bugatti&hall=alpine`. If you already have a matching export, place **bugatti.glb** and **bugatti.ao** in **local-assets/models/** and run `npm run dev:local`. Restart Vite after adding files. Keep the development server private. The car also works without the garage.

### Run Underground Garage locally

Use the same [CGTrader download](https://www.cgtrader.com/free-3d-models/car/sport-car/bugatti-chiron-super-sports-300) and Blender 5.2 installation as in the Chiron instructions above. Stop Vite before exporting. The [garage exporter](tools/export-garage.py) hides the original car, bakes wall and floor lighting in Cycles and exports the architecture in metres. The viewer renders the selected car and reflections separately.

```powershell
$scene = Join-Path $HOME 'Downloads/uploads_files_4478463_Underground+Garage+Scene.blend'
$blender = 'C:\Program Files\Blender Foundation\Blender 5.2\blender.exe'
$halls = Join-Path $PWD 'local-assets/halls'
New-Item -ItemType Directory -Force -Path $halls | Out-Null
& $blender -b --factory-startup --disable-autoexec $scene --python-exit-code 1 -P tools/export-garage.py -- $halls
if ($LASTEXITCODE) { throw 'Garage export failed' }
npm run dev:local
```

Use `npm run dev` for the garage alone. The stricter `npm run dev:local` command also requires the Chiron files from the previous section. The **Underground** option appears when **garage.glb**, **garage-floor.jpg** and **garage-wall.jpg** are all present in **local-assets/halls/** at startup. Open `?car=bugatti&hall=garage` to inspect the fluorescent reflections.

### GitHub Pages deployment

The [Pages workflow](.github/workflows/pages.yml) builds the standard four-car demo for forks. The upstream site has permission to host the Chiron and Underground Garage. Its build retrieves the car GLB, baked occlusion, garage GLB and both surface maps from a pinned historical revision, checks [all five SHA-256 digests](.github/licensed-assets.sha256) and runs `npm run build:pages:licensed`. It defaults to Chiron in Alpine Hall and offers four halls. The build fails if any required asset is missing.

This does not erase earlier Git history. Before rewriting that revision, move the approved files to durable asset storage and update the workflow download URLs. Update the hashes together when replacing the export. If a file fails verification, deployment stops.

Pages serves these files publicly. Git ignore rules keep them out of new source commits. Other deployments need their own rights for distribution. Use `npm run build:pages` to omit both optional assets even if their files exist. The `npm run build:pages:chiron` variant includes only the optional car.

## How the renderer works

Start with a straight line in the ceiling. Its reflection tells you how the hood curves, its width tells you how rough the paint is, and a break in the line can reveal a panel seam. The renderer combines physically based rendering (PBR), a captured lighting environment and separate reflection cameras to preserve those cues as you orbit.

The four diagrams below are animated SVGs. Each also works as a still illustration when reduced motion is enabled.

### 1. Give the bodywork something to reflect

A polished hood reads as curved because a straight beam bends in its reflection. A uniformly bright environment can flatten that cue. Alpine Hall has bright glazing separated by dark mullions, a roof grid and concrete supports. A broad highlight reveals the panel shape, while a narrow seam exposes mistakes in the normals.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/room-lighting.svg#still">
  <img src="docs/room-lighting.svg" alt="Room lighting flows into a probe one metre above the floor. Filtering lets paint reflect crisp window frames while rubber shows a soft gradient.">
</picture>

1. **Light the architecture.** [The hall library](showroom/halls/library.js) loads a 1K HDR panorama for daylight. Alpine Hall also uses a separate 8K-wide mountain panorama for the visible view through the glass. This keeps distant landscape detail independent of the texture used to light rough surfaces. Embedded viewers can also enable night lighting with a [shared set of softboxes](showroom/lighting/softboxes.js).
2. **Capture the room from the car.** [The room probe](showroom/lighting/probe.js) temporarily offsets the architecture so the capture point sits one metre above the floor. It includes a simplified ground surface with reduced bounce under the car. Three.js produces a prefiltered mipmapped radiance environment map (PMREM), which lets rough materials sample a blurrier version of the same surroundings.
3. **Reuse the capture.** [The lighting controller](showroom/lighting/lighting.js) rebuilds the probe when the room or day/night state changes. Orbiting and changing paint reuse it. Rebuilding on every frame would add work without moving the capture point.

In Alpine Hall the skylight supplies the key light. The side panes transmit less light into the probe so the doors and lower panels stay darker than the hood. This leaves the visible mountain panorama unchanged. Compare a light and dark paint from the same angle before changing a hall's intensity.

The [reflection shader](showroom/lighting/projection.js) traces a ray from each surface to an approximate room boundary, then samples that hit from the probe's capture point. Oak Rotunda uses a cylinder. The other rooms use boxes sized to their main lights. This gives different parts of the windshield and hood different views of the ceiling without recapturing the room. Rough materials fade back to the filtered environment. Keep these bounds in sync when resizing a hall.

In Alpine Hall the floor and paint project the same roof grid along the sun direction. Its shadows soften with distance from the beams. The clearcoat reflects the roof directly from the room capture. Diffuse lighting stays fixed as you orbit.

### 2. Separate pigment, flakes and clearcoat

![High rear view of the blue Centenario Roadster and its engine cover in Oak Rotunda](docs/centenario-rotunda.jpg)

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/paint-layers.svg#still">
  <img src="docs/paint-layers.svg" alt="A cutaway shows light reflecting from clearcoat and metallic flakes above the pigment. A highlight moves across the curved panel.">
</picture>

[The vehicle adapter](showroom/vehicle/vehicle.js) upgrades matched body materials to Three.js physical materials. [The paint shader](showroom/vehicle/materials.js) modifies specific shader chunks so the body can keep its original texture information while responding to the selected finish.

- **Base color and roughness** control the broad response. At grazing angles a tint adjustment darkens the pigment. A height-based reduction in indirect light keeps low rocker panels from receiving as much fill as the roof.
- **Metallic flakes** use a perturbed normal for a second environment lookup. Metalness and viewing angle control its contribution. The flake response sits underneath a separate, smoother clearcoat.
- **Clearcoat** carries the sharp reflection of the room. A small procedural normal variation mimics orange peel. Screen-space derivatives fade the variation and grain when a pixel covers too much surface to resolve them.
- **Panel edges** can use [an optional shader bevel](showroom/vehicle/bevel.js). It blends toward a neighboring normal over about 1.65 mm and fades out when the bevel is too small on screen. This rounds a highlight but leaves the silhouette unchanged.
- **Material-specific details** stay with the model. The [Chiron](vehicles/bugatti/chiron/index.js) retains weave contrast when recolored. The [Model Y](vehicles/tesla/model-y/panel-normals.js) refines selected panels and window seals before shading.

The [Aventador](vehicles/lamborghini/aventador/index.js) uses different reflection settings for each finish. Arancio Argos has a warm pearl reflection beneath the clearcoat. Rosso Mars has a less metallic base and a softer red reflection. The values approximate [Arancio Argos](https://www.flickr.com/photos/79753790@N07/albums/72177720324652050) and [Rosso Mars](https://www.flickr.com/photos/79753790@N07/50480811588) in dealer photographs. Changing swatches resets the specular tint, index of refraction and clearcoat strength together.

The [Ferrari SF-26](vehicles/ferrari/sf26/index.js) stores several colors in one paint texture. A red mask confines swatch changes to the racing red panels and preserves the white and carbon areas. The sponsor graphics remain separate. For tyres without texture maps, the [sidewall helper](showroom/vehicle/sidewalls.js) uses each axle's position and rolling radius to align moulded lettering and ribs. The SF-26 keeps its supplied slicks and sidewall maps.

If a reflected tube zigzags across a door, inspect vertex normals, shared edges and the silhouette first. Raising roughness can conceal the kink at the cost of every other reflection.

### 3. Keep glass clear and lamps legible

The toolbar toggles the vehicle lights independently of daylight. Each road car specifies its projector material and one or more mirrored modules in `spec.headlamps`. Measure each centre (`origin`) and the horizontal and vertical lens radii (`radii`) in metres after vehicle alignment. Set `width` to the lateral spread per metre and distribute `power` across the modules on one side. The [projector shader](showroom/vehicle/projector.js) keeps the rim reflective and concentrates light along the viewing axis. The floor evaluates the beam against its normal and diffuse texture with distance falloff. This approximates light on the floor only. It does not simulate airborne dust or trace rays onto walls. Leave the modules out for cars without headlights.

[Glazing](showroom/vehicle/glazing.js) separates the light reflected by the pane from the background transmitted through it. A Fresnel term increases reflection toward grazing angles. In simplified form the blend is `reflection + background × transmission × (1 − Fresnel)`. This lets the windshield reflect a bright window while preserving cabin detail.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/cabin-glass.svg#still">
  <img src="docs/cabin-glass.svg" alt="The renderer saves the cabin and depth, shifts the glass sample by up to five pixels, then adds moving reflections of the room.">
</picture>

When floating-point color buffers are available, [the cabin pass](showroom/render/refraction.js) copies the scene behind the windows, including view depth. The shader estimates pane thickness from orientation, ranging from 4 mm on the sides to 5.6 mm overhead. It uses the refracted path length to attenuate transmission and adds a subtle green tint to the transmitted scene. The offset is capped at five pixels and fades near depth discontinuities and screen edges. It cannot recover objects outside the frame. A mesh that mixes opaque trim with glass stays in the main pass, so split the panes before export.

Keep transparent panes on different sides of the cabin in separate meshes for back-to-front sorting. The [Model Y adapter](vehicles/tesla/model-y/parts.js) separates its windshield, pillars and quarter panes after loading the vertex bake. Each piece has its own sorting centre and shares the original vertex buffers.

Lamp covers, emissive elements and cabin glass are separate roles. Turn **Headlamp glass** and **Vehicle lights** off independently to spot an incorrectly assigned mesh. [Bloom](showroom/render/effects.js) thresholds bright HDR samples before filtering so a narrow luminous strip can glow without turning the entire housing white. Underground uses only the two finest bloom levels to keep the fluorescent tubes bright without washing out the garage.

### 4. Anchor the tires and control reflected light

![Aventador front wheel with brake disc, caliper and floor contact shadow](docs/aventador-wheel.jpg)

A car can appear to float even when its lowest vertex touches the floor. Check all four tires before tuning shadow strength. The [Centenario correction](vehicles/lamborghini/centenario/roadster.js) rotates the car around its rear contact line to correct the source model's rake.

| Technique               | What it contributes                                                | Where to look                                                                                  |
| ----------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| Baked vertex visibility | Persistent darkening inside recesses and around trim               | [Offline baker](tools/bake.py) and [material hook](showroom/vehicle/materials.js)              |
| Vehicle self-shadow     | Soft shadows from mirrors, arches and overlapping panels           | [Light-space depth map](showroom/lighting/self-shadow.js)                                      |
| Half-resolution GTAO    | View-dependent detail where nearby surfaces meet                   | [Effects](showroom/render/effects.js) and [depth-aware composite](showroom/render/pipeline.js) |
| Projected masks         | Contact under the chassis and a directional shadow in Alpine Hall  | [Car shadow](showroom/lighting/car-shadow.js) and [pier projection](showroom/halls/alpine.js)  |
| Part-specific materials | Rubber grain, alloy, enamel and circular machining marks on rotors | [Finish roles](showroom/vehicle/finishes.js)                                                   |

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/shadow-depth.svg#still">
  <img src="docs/shadow-depth.svg" alt="Light hits the SF-26 nose support first. Sixteen depth comparisons soften the resulting shadow across the paint and racing decal.">
</picture>

Look at the upright on the SF-26 nose. From the light's point of view, the upright is closer than the paint beneath it. The renderer records the nearest opaque surface in a 2048 x 2048 depth map. For each visible point on the car, it compares the point's distance from the light with that stored depth. Alpine Hall uses the floor shadow's daylight direction. Other halls approximate the dominant overhead light bank with one direction. A 16-sample filter softens the edges and adjusts the depth comparison for the slope of each panel. The renderer reuses the map while orbiting and changing paint, then updates it when the light direction or door pose changes. The Ferrari decals receive shadows without casting the outline of their transparent backing. Glass and emissive output stay clear.

The [floor reflector](showroom/lighting/reflector.js) renders a mirrored view with four samples and power-of-two texture dimensions. [The floor material](showroom/lighting/hall-floor.js) filters the mip chain according to roughness, occlusion, texture resolution and the room. This keeps a thin light from alternating between bright and dark rows as the camera moves. The side mirrors use [separate reflected cameras](showroom/vehicle/side-mirrors.js) fitted to each glass plane. They skip recursive mirror reflections and retain the floor shadows.

### 5. Keep motion responsive and still images clean

![Pearl white Tesla Model Y under cyan and pink neon arches with colored reflections on the tunnel floor](docs/model-y-tunnel.jpg)

[The frame loop](showroom/core/showroom.js) caps the drawing buffer at twice CSS resolution and about 4.2 million pixels. The camera uses [time-based inertia](showroom/camera/orbit.js). During motion the renderer displays the central sample. Once the view stops changing, [the resolve pass](showroom/render/resolve.js) averages nine subpixel positions, including the centre. Any visual change starts the sequence over.

The car, baked occlusion and initial hall assets download in parallel. [Web Workers](showroom/core/worker-task.js) decode the HDR panorama and refine the [Model Y panels](vehicles/tesla/model-y/panels.worker.js). Switching cars terminates the old viewer's workers. GPU uploads and the first room capture still run on the main thread.

The composite combines occlusion and bloom in linear color, rolls off highlights with a film curve and applies display color conversion at the end. When the final sample is complete the viewer skips further draws until something changes. For a screenshot, wait for `viewer.settled` after `viewer.ready`. The model can be loaded several frames before the final edges are clean.

## Add a car

A new car needs a model and one definition file. [Vite discovers definitions](vehicles/catalog.js) at build time. [The registry](vehicles/registry.js) checks the metadata and resolves paths under `public/models/`. Only the selected car's model and textures are requested at runtime.

### 1. Inspect the asset

- Start with a **self-contained GLB** in `/embed.html`. Try the orientation control and the material list before writing a preset. For a multi-file glTF, keep the mesh, buffers and texture files together and test through a URL. Meshopt is configured. Draco and KTX2 need additional decoders.
- Use **Y up, +Z forward**. The adapter scales the Z extent to the specified length in metres and places the lowest vertex at ground level. Remove turntables, detached parts, hidden floor meshes and stray vertices that distort the bounds.
- Separate painted panels, cabin panes, lamp lenses, emitters, tire rubber, brake discs, rims and mirror glass. Check normals under a long reflected line. Preserve intentional creases and UV seams.
- Keep texture filenames and letter case identical to the exported references. A mismatch can work on a Windows checkout and fail on the deployed site.
- Record the artist, source URL, license and modifications. Check whether the model and textures may be distributed as downloadable web assets before publishing them.

### 2. Add a definition

Put the model at `public/models/example-coupe/car.glb`. Create `vehicles/example/coupe/index.js`. Replace the example credit fields and material names with values from your export.

```js
export default {
  id: 'example-coupe',
  brand: 'Example',
  model: 'Coupe',
  artist: 'Original artist',
  source: 'https://example.org/model',
  license: 'License name',
  spec: {
    url: 'example-coupe/car.glb',
    length: 4.6,
    paint: ['BodyPaint'],
    finishes: [
      // Label, sRGB color, metalness, roughness
      ['Blue', '#2065b9', 0.79, 0.32],
      ['White', '#e6e6e8', 0.62, 0.32],
    ],
    windows: ['CabinGlass'],
    glass: ['LampCover'],
    mirrorGlass: 'MirrorSurface',
    lights: {
      // Emission color, daytime intensity, nighttime intensity
      DaytimeRunningLight: [0xf5faff, 2, 10],
    },
  },
}
```

For the first load, you can omit everything inside `spec` except `url` and `length`. Add paint switching after verifying the material names. Run `npm run test:catalog` and open `/?car=example-coupe&hall=alpine`. The default export is discovered automatically. Keep its ID stable so existing links keep working.

| Setting                          | When to use it                                                                                                                                                          |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `label`, `trim`, `year`, `order` | Customize the dropdown and title. Lower order values appear first.                                                                                                      |
| `licenseUrl`                     | Link to the actual terms when they live separately from the model page. Source and license links use HTTPS.                                                             |
| `spec.yaw`                       | Use radians. Try `Math.PI` when the car faces backwards.                                                                                                                |
| `spec.wheels`                    | Supply half-track, front axle distance and rear axle distance from the centre, all in metres. These locate the floor shading. The mesh determines actual wheel contact. |
| `spec.windows`                   | Omit for automatic detection, or use an empty array to disable it. Adjust `windowTransmission` for tint.                                                                |
| `spec.mirrorGlass`               | Name the mirror surface only. Both exterior panes must be present. Their planes are fitted at load time and assume fixed housings.                                      |
| `spec.bevel`                     | Enable for hard static body edges. Expanded geometry takes extra memory. Check distant highlights as well as close-ups.                                                 |
| `spec.tune(root, signal)`        | Return a promise for asynchronous corrections and forward the abort signal to workers. See [Lamborghini finishes](vehicles/lamborghini/shared.js).                      |
| `adapt(preset)`                  | Wrap preparation when a model needs work before matching or after preparation. See [Model Y](vehicles/tesla/model-y/index.js).                                          |

### 3. Bake optional occlusion

The [Node exporter](tools/bake.mjs) traverses meshes in viewer order. The [Python tracer](tools/bake.py) samples 128 directions by default and writes one visibility byte per vertex. Nearby obstructions contribute more than distant ones. Run these commands on trusted local models with normals and static triangle geometry.

```sh
python -m pip install numpy embreex
node tools/bake.mjs public/models/example-coupe/car.glb public/models/example-coupe/car.ao
```

Set `spec.aoUrl` to `example-coupe/car.ao`. Rebuild it after any change to mesh order, subdivision or vertex layout. Matching byte counts cannot detect vertices that were reordered. If a tuning hook changes topology, reproduce that step in the baker. The Model Y uses its own `--model-y` path and 384 directions. Omit `aoUrl` while diagnosing a new mesh to isolate live occlusion.

### 4. Review the car in motion

| Symptom                                         | First check                                                                                                                  |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Paint changes also recolor trim                 | Split shared materials before matching. Check whether a source color or roughness map still encodes the old finish.          |
| Roof highlights look jagged                     | Orbit in Light Tunnel. Look for coarse geometry, a hard normal seam or overlapping surfaces along the bend.                  |
| Glass is cloudy or very dark                    | Check for duplicated panes, an opaque interior shell or lamp covers included in `windows`. Compare with refraction disabled. |
| One tire floats                                 | Inspect the actual minimum Y of each tire in world space. A global offset cannot correct unequal axle heights.               |
| Small dark triangles appear after re-export     | Disable the baked map and check vertex order. Inspect winding and coincident surfaces next.                                  |
| Lights shimmer on the floor                     | Compare a stationary frame with a slow drag. Inspect reflection texture filtering and subpixel light widths.                 |
| A shader stops working after upgrading Three.js | Check the `onBeforeCompile` replacement points against the new shader chunks. A missing match can silently skip an effect.   |

## Embed the viewer

Run `npm pack` in this repository and install the resulting tarball in a Vite app. The package exports the renderer. Host the model yourself and copy `public/halls/` to the consuming app's public directory. Give the canvas a nonzero CSS height.

```js
import { createShowroom, vehicle } from 'virtual-showroom'

const base = import.meta.env.BASE_URL
const viewer = createShowroom(document.querySelector('canvas'), {
  vehicle: vehicle({ url: base + 'models/example-coupe/car.glb', length: 4.6 }),
  hallAssets: base + 'halls/',
  initialHall: 'alpine',
})

if (await viewer.ready) {
  viewer.view('profile')
  viewer.setEffects({ night: true })
}

// Call viewer.dispose() on unmount or before reusing the canvas.
```

Use `viewer.setHall('rotunda')` to change rooms while preserving the vehicle. Use `viewer.setColor(index)` only when the preset defines finishes. See the [API and asset notes](showroom/README.md) and the [model integration guide](vehicles/README.md).

## Development and deployment

| Command                                                   | What it checks or creates                                                                                              |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `npm run verify`                                          | ESLint, formatting, catalog checks, production build and browser suites on a temporary preview server                  |
| `npm run test:catalog`                                    | Model discovery, required credits, duplicate IDs and asset paths                                                       |
| `npm test`, `npm run test:vehicles`, `npm run test:halls` | Individual browser suites with Vite running. Override the server with `SHOWROOM_URL`, including a trailing slash.      |
| `npm run docs:shots`                                      | Rebuild and refresh the seven 1600 × 900 JPEGs in [docs](docs/) using [the camera definitions](tools/readme-shots.mjs) |
| `npm run docs:shots:licensed`                             | Refresh all ten screenshots including the Chiron and Underground. Requires both optional local exports.                |
| `npm run visual`                                          | Save optional regression captures under the ignored `screenshots/` directory with Vite running                         |
| `npm run format`, `npm run lint:fix`                      | Apply Prettier formatting and available ESLint fixes                                                                   |
| `uvx ruff check tools`, `uvx ruff format --check tools`   | Check the optional Python exporter and baking scripts                                                                  |
| `npm run build:pages`                                     | Build with the GitHub Pages base path `/showroom/`                                                                     |

[The GitHub Actions workflow](.github/workflows/pages.yml) checks pushes to `main`, builds the site and publishes only `dist/` to [GitHub Pages](https://jeantimex.github.io/showroom/). Everything under `public/` is included in the deployment. Keep source Blender files, credentials and unpublished assets outside that directory. If the deployment URL changes, update the Vite base, canonical URL, social cards, structured data and [sitemap](public/sitemap.xml) together.

## License

The original renderer, shaders, controls, procedural room code and development tools are available under the [MIT License](LICENSE). Keep the copyright and permission notices when distributing the software.

Models, textures, environment maps, screenshots and brand marks have separate terms. See [asset credits and modifications](ASSETS.md) and [third-party software notices](THIRD_PARTY_NOTICES.md). **The Model Y is for noncommercial use only.** The npm package contains the renderer and documentation without demo assets.
