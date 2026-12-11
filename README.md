# Stern Gerlach

An interactive Stern–Gerlach workbench, drawn like the black-box diagrams in quantum mechanics textbooks, in black ink with red spin-up and blue spin-down beams.

**Run it in your browser:** https://josephgodoy.github.io/stern_gerlach/

A beam of spin-½ electrons leaves an oven and passes through Stern–Gerlach devices. Each device measures spin along its axis and splits the beam into a **+** and a **−** output. Every output beam can end in a detector, be blocked, or feed another device, so the apparatus is a branching tree: you can analyze both beams of a device at once.

## Features

- **Branching apparatus.** Click a **+** on any beam to add a device there, up to twelve. Click a detector to block its beam, or a block to put a detector back.
- **Inspector.** Click a box to select it. The inspector shows its measurement axis, its full tally and where its beams go (detector, block or another device). Click the oven to change the source.
- **Bloch sphere.** Each device's axis is drawn on a Bloch sphere with the incoming spin. Drag the yellow handle to aim the device, or drag elsewhere to turn the sphere. Axes are **Z**, **X**, **Y**, or a tilted **n̂** set by θ (from Z) and φ (from X toward Y); dragging near a principal axis snaps to it.
- **Recombining.** A device set to *Recombines* merges its two beams again without recording the path (Feynman's modified Stern–Gerlach apparatus). Nothing is measured, so the spin state passes through unchanged.
- **Readouts on the drawing.** Every box has a split bar with a mark at the quantum-mechanical prediction, every detector counts its hits, and every beam is labelled with the ket it carries, such as |+z⟩ and |−x⟩.
- **Convergence chart.** The selected device plots its measured spin-up fraction against the number of electrons on a log scale, inside a funnel showing the 95% range around the prediction.
- **Three sources:** an unpolarized oven, a prepared state along any axis, or a **mystery state** with a hidden direction to find. Finding it gets a celebration.
- **Challenges.** Ten puzzles, from a four-way split to undoing a measurement, are checked as you build. Progress is kept in the browser.
- **One electron at a time.** With one electron per shot, its path through the apparatus lights up and is written out.
- **Undo and redo** for every change, with buttons or Ctrl/Cmd+Z and Ctrl+Shift+Z (or Ctrl+Y).
- **Shareable links.** The setup lives in the address bar, so it can be bookmarked or shared. Links from the earlier chain version still open.
- **Keys:** **F** fires (hold it for a burst), **S** starts or stops the stream, and **Delete** removes the selected device. An optional sound plays a Geiger-counter click for each shot.
- **Presets** for the classic sequences, including Z then X then Z, its recombined version, and Z followed by X on both beams.
- Black ink on white with a splash of color: red for spin up, blue for spin down, yellow for the controls you press. The same look holds in every color scheme.

### Link format

The hash is a source token followed by the apparatus in preorder. A device is its axis (`z`, `x`, `y`, or `n{θ}a{φ}`) plus `s` if it splits and measures or `r` if it recombines. Its ports follow: `d` for a detector, `k` for a block, or another device. A splitting device lists its spin-up port first.

| Example | Meaning |
| --- | --- |
| `#u-zs-xs-d-d-k` | Unpolarized oven; Z sends spin up to an X device with two detectors and blocks spin down |
| `#u-zs-xs-d-d-xs-d-d` | Z, then X on both beams: four detectors |
| `#u-zs-xr-zs-d-d-k` | Z, then X recombined, then Z |
| `#sxp-zs-d-d` | Prepared \|+x⟩ into one Z device (`sxm` for \|−x⟩) |
| `#q-n90a0s-d-d` | Mystery state into a device tilted to θ 90°, φ 0° |

## Running it

The app is hosted on GitHub Pages at https://josephgodoy.github.io/stern_gerlach/ and redeploys on every push to `main`.

To run it locally there is no build step or dependency. Open `index.html` in a browser, or serve the folder:

```bash
python3 -m http.server 8000
```

then visit http://localhost:8000.

## The physics

Each electron is simulated individually as it walks the tree. A pure spin state is a unit Bloch vector **r**. A device along unit vector **n̂** gives + with probability (1 + **r**·**n̂**)/2 and leaves the electron in +**n̂** or −**n̂**. For two consecutive devices this is cos²(α/2), with α the angle between their axes. The oven's beam is unpolarized, so the first device always splits 50/50. A recombining device passes the state through untouched. The predictions shown beside the counts come from the same rules applied exactly.

The historical experiment (Stern and Gerlach, 1922) used silver atoms. Like most textbooks, this simulation idealizes the beam as spin-½ electrons.

## Files

| Path | Contents |
| --- | --- |
| `index.html` | Page structure and explanatory notes |
| `style.css` | Styling: black ink on white with red, blue and yellow accents |
| `src/physics.js` | Spin-½ predictions and Monte Carlo simulation, no DOM |
| `src/app.js` | Tree layout and drawing, inspector, Bloch sphere, chart, challenges, undo and links |
| `test/physics.test.js` | Tests for the physics, including branching and recombining trees |

## Tests

With Node.js 18 or later:

```bash
node --test
```

## License

MIT. See [LICENSE](LICENSE).
