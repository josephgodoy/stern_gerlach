# Stern Gerlach

An interactive, black-and-white simulator of sequential Stern–Gerlach experiments, drawn like the black-box diagrams in quantum mechanics textbooks.

**Run it in your browser:** https://josephgodoy.github.io/stern_gerlach/

A beam of spin-½ electrons leaves an oven and passes through a chain of Stern–Gerlach devices. Each device measures spin along its axis and splits the beam into a **+** and a **−** output. You choose which output continues to the next device; the other is blocked. The last device sends both outputs to detectors.

## Features

- Add up to eight devices, each fed by one output beam of the device before it.
- Measurement axis per device: **Z**, **X**, **Y**, or a tilted axis **n̂** set by angles θ (from Z) and φ (from X toward Y).
- Pick the beam that continues by clicking a port on the drawing or with the “Next device gets” buttons.
- Fire 100 to 100,000 electrons per shot, or stream them continuously.
- Each device shows how many electrons entered and how many came out spin + and spin −. A split bar compares the measured fractions with the quantum-mechanical prediction.
- Preset experiments: Z then Z, Z then X, Z then X then Z, and others.
- Light and dark themes follow the system setting.

## Running it

The app is hosted on GitHub Pages at https://josephgodoy.github.io/stern_gerlach/ and redeploys on every push to `main`.

To run it locally there is no build step or dependency. Open `index.html` in a browser, or serve the folder:

```bash
python3 -m http.server 8000
```

then visit http://localhost:8000.

## The physics

Each electron is simulated individually. A pure spin state is a unit Bloch vector **r**. A device along unit vector **n̂** gives + with probability (1 + **r**·**n̂**)/2 and leaves the electron in +**n̂** or −**n̂**. For two consecutive devices this is cos²(α/2), with α the angle between their axes. The oven's beam is unpolarized, so the first device always splits 50/50.

The historical experiment (Stern and Gerlach, 1922) used silver atoms. Like most textbooks, this simulation idealizes the beam as spin-½ electrons.

## Files

| Path | Contents |
| --- | --- |
| `index.html` | Page structure and explanatory notes |
| `style.css` | Black-and-white styling |
| `src/physics.js` | Spin-½ predictions and Monte Carlo simulation, no DOM |
| `src/app.js` | Drawing, controls and counting |
| `test/physics.test.js` | Tests for the physics |

## Tests

With Node.js 18 or later:

```bash
node --test
```

## License

MIT. See [LICENSE](LICENSE).
