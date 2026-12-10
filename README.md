# Stern Gerlach

An interactive simulator of sequential Stern–Gerlach experiments, drawn like the black-box diagrams in quantum mechanics textbooks, in black ink with red spin-up and blue spin-down beams.

**Run it in your browser:** https://josephgodoy.github.io/stern_gerlach/

A beam of spin-½ electrons leaves an oven and passes through a chain of Stern–Gerlach devices. Each device measures spin along its axis and splits the beam into a **+** and a **−** output. You choose which output continues to the next device; the other is blocked. The last device sends both outputs to detectors.

## Features

- Add up to eight devices, each fed by an output beam of the device before it.
- Measurement axis per device: **Z**, **X**, **Y**, or a tilted axis **n̂** set by angles θ (from Z) and φ (from X toward Y).
- Choose which beam goes on (**↑ Up** or **↓ Down**) by clicking a port on the drawing or with the card's buttons. **Both** sends both beams on and recombines them without recording the path (Feynman's modified Stern–Gerlach apparatus), so nothing is measured and the spin state passes through unchanged.
- Each device shows how many electrons entered and how many came out spin up and spin down. A split bar compares the measured fraction with the quantum-mechanical prediction, and a bracket marks where 95% of runs of that size should land.
- Beams are labelled with the kets they carry, such as |+z⟩ and |−x⟩.
- Three sources: an unpolarized oven, a prepared state along any axis, or a **mystery state** with a hidden direction to find and then reveal.
- Fire 1 to 100,000 electrons per shot, or stream them. With one electron per shot, the detector it hits flashes and its path is written out.
- Presets for the classic sequences, including Z then X then Z and its recombined version.
- The setup is kept in the address bar (for example `#u-zp-xb-zp`), so it can be bookmarked or shared.
- Keys: **F** fires (hold it for a burst) and **S** starts or stops the stream. An optional sound plays a Geiger-counter click for each shot, with a high blip for spin up and a low one for spin down in one-electron mode.
- Finding a mystery state's direction gets a small celebration.
- Black ink on white with a splash of color: red for spin up, blue for spin down, yellow for the controls you press. The same look holds in every color scheme.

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
| `style.css` | Styling: black ink on white with red, blue and yellow accents |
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
