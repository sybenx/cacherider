# Cache Rider hand-out cards

Business cards (3.5 × 2 in) to hand to riders: ten to a US Letter sheet, 2 columns × 5 rows, the Avery 8371/5371 layout (0.75 in side margins, 0.5 in top and bottom, no gaps).

- `cache-rider-cards.pdf`: print this. Page 1 is the fronts, page 2 the backs.
- `preview-front.png`, `preview-back.png`: one card each side, at 600 dpi.
- `cards.html`: the same sheet as one self-contained page (fonts and QR inside). It is made by `build.mjs`, so edit that.

## Printing

- Paper: US Letter. Plain paper (cut along the marks in the margins) or Avery 8371/5371 perforated card stock.
- Scale: **100% / Actual size**. Turn off "Fit to page" and "Shrink to fit", or the cards come out the wrong size.
- Two-sided: **flip on long edge**. The backs page has its columns swapped, so each back lands behind its front.
- If your printer can't print both sides: print page 1, put the sheet back in the tray face-down with its top going in first (this varies by printer, so try one sheet), then print page 2.
- Check one sheet first: hold it up to a light to see that the backs sit behind the fronts, and scan a card with a phone.

## Making it again

From the repo root:

```sh
node print/rider-cards/build.mjs          # cards.html, the PDF and both previews, then the checks
node print/rider-cards/build.mjs --html   # cards.html only
```

It needs Playwright, which `tools/smoke` already has (`npm ci` there if it's missing). The script makes the QR on this machine with `vendor/qrcodegen.mjs`, uses the app's own fonts from `fonts/`, and closes its headless browser when it finishes or fails.

The checks it runs: the fonts loaded, nothing spills off a card, every back sits at its front's place mirrored left to right, and the QR as drawn matches the encoder module for module.
