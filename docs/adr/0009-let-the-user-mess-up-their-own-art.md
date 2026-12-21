# 9. Let the user mess up their own art

Status: accepted (2026-12-21)

## Context
While designing the crop frame (#102), we considered making the caption presets place text
inside the frame when it's on, so a crop would "fix up" the layout around it. The owner
rejected this: a crop is usually the last step, after the piece is finished, and a tool that
moves things the user has already placed is a step backwards. The owner's principle is
**"let the user mess up their own art."**

## Decision
- **A tool does its own job and nothing else.** It changes only what the user is pointing
  at. It doesn't move, resize, re-wrap, clip or re-place anything else in the picture to keep
  it "looking right".
- **The user's choices win.** If something the user did makes the picture look wrong (text
  hanging off the frame, a layer half outside the canvas), the app shows it as it is and
  leaves it. It doesn't correct it, block it or ask about it.
- **Tools stay simple and predictable.** Turning a feature on or off, or moving it, must
  never break other work. A tool doesn't need to know about other tools to do its job.
- **Showing beats fixing.** The app may help you *see* a problem: dimming outside the crop
  frame, an output size in the status bar, a message after copying. It doesn't act on the
  problem for you.

## Consequences
- The crop frame (#102) decides only what gets exported. Caption presets, text wrapping
  and layer positions ignore it.
- New features are checked against this ADR. Any automatic adjustment to other parts of the
  picture needs the owner's decision first.
- Some layouts will look wrong until the user fixes them by hand. That is accepted.
- This is about the picture. Guarding the user's *work* still applies: undo, refusing text too
  large to draw (#79), and keeping files in the Files panel are not "fixing the art".
