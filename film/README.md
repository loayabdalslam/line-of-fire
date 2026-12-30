# Line of Fire: launch film

[Watch it](../docs/trailer.mp4), or download the full film from [Releases](../../../releases/latest): 1920 x 1080, 60 fps, 1:44, stereo.

Every picture is the real game, running its real server code and renderer. Scenes are staged: soldiers and
vehicles are placed and given orders, and the camera is free. Vehicle and soldier behaviour, damage, collapses,
interface and sound effects come from the game itself. In the building collapse the charges are set off by the script.

## Rebuild

    node film/run.mjs still <shot>@<sec,...>   quick look at a shot (film/out/still)
    node film/run.mjs shot <shot> [...]        film shots: picture and game sound
    node film/run.mjs titles [card ...]        title cards
    python film/score.py                       music
    python film/edit.py mix                    sound mix
    python film/edit.py cut                    final film

Needs Chrome, FFmpeg, and Python with numpy, scipy, soundfile (and Pillow for `cs.py`).

- `shots.js`: every shot (cast, orders, camera)
- `edit.py`: order, lengths, title times, sound levels
- `score.py`: the original score, fully synthesised, with drums layered on the game's own explosion recording
- `titles.html`: title cards
- `boot.js`, `film.js`, `stage.js`, `run.mjs`: the camera rig

## Credits when publishing

Models and sounds include CC BY works: put the list in `client/assets/CREDITS.md` in the video description.
The score is original to this project.
