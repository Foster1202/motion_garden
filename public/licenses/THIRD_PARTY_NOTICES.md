# Third-party notices

The root [LICENSE](LICENSE) covers original project software, artwork and documentation.

## Dependencies and models

Third-party packages, MediaPipe models/WASM, and any externally sourced material retain their own licenses. This repository license does not relicense them or claim ownership of them. See [package-lock.json](package-lock.json) and [the MediaPipe manifest](public/mediapipe/manifest.json) for dependency/source provenance. Offline license texts for Phaser, Three.js, Capacitor and MediaPipe accompany both installers in `assets/public/licenses/` (Android) or `dist/licenses/` (Mac ASAR), with versions in `public/licenses/manifest.json`. AndroidX and Cordova notices accompany the Android distribution. New third-party dependencies require their own license review.

## macOS desktop runtime

The local Mac application bundles Electron 45.8.2 (MIT) and its Chromium/Node.js dependencies. Electron's `LICENSE` and `LICENSES.chromium.html` are retained in the application distribution. See [Electron licensing](https://github.com/electron/electron/blob/main/LICENSE). `electron-builder` is a build-time dependency and is not included as a runtime npm dependency in the application. Original project `LICENSE` and this notice are included in `app.asar`. The installer is ad-hoc signed and has not been notarized by Apple.

## Android runtime

The Android app uses Capacitor 8.7.2 (MIT), Apache Cordova Android (Apache-2.0) and AndroidX components (Apache-2.0). The runtime license files and project license are bundled for offline access. The Android System WebView is supplied and updated by the device, rather than redistributed in the APK. No camera photos plugin is used; video is processed locally by the existing MediaPipe flow.

## Menu typefaces

The two third-party WOFF2 files in `public/assets/fonts/` are local subsets under the SIL Open Font License 1.1. They cover the Home and Selection text in `src/game/scenes/MenuScene.ts`, including saved modes and digits. When changing the copy, check for new characters before subsetting again.

- [Chiron GoRound TC v1.012](https://github.com/chiron-fonts/chiron-go-round-tc/blob/v1.012/VAR_TTF/ChironGoRoundTCVF.ttf) supplies Traditional Chinese, punctuation and arrows. The [license and credits](public/assets/fonts/chiron-OFL.txt) accompany `chiron-menu.woff2`. The subset retains variable weight and proportional punctuation.
- [Fredoka 2.001](https://github.com/google/fonts/tree/main/ofl/fredoka) supplies Latin letters and digits. The [license and credits](public/assets/fonts/fredoka-OFL.txt) accompany `fredoka-menu.woff2`. FontTools instantiated the subset at weight 620 and width 100.

The four glyphs in `garden-lettering.woff2` were drawn specifically for 動態花園 using the project's cover concept as reference.

## Audio asset provenance

Updated 2026-12-01.

The runtime files in `public/assets/audio/` include original effects and music, a CC0 crowd celebration recording and the supplied Cantonese recordings under `voice/`.

### Original music

The five compositions, three synchronized stems and three musical cues under `public/assets/audio/bgm/` were created for Motion Garden without third-party recordings or instrument samples. The scores and offline synthesis are in `scripts/music/`. Run `npm run generate:bgm` with Node.js and FFmpeg to render the 32 kHz stereo FLAC files. Attribution is Motion Garden contributors. The audio follows the project’s CC BY-NC 4.0 artwork license and the generation scripts follow PolyForm Noncommercial 1.0.0, to the extent of rights held by the contributors. [Project license](LICENSE) [Audio documentation](docs/audio-system.md)

### Original effects

`click.wav`, `grab.wav`, `success.wav` and `berry.wav` are original procedural compositions generated for Motion Garden by `scripts/generate-audio.py`. Their waveforms use sine harmonics with a smooth attack, exponential decay and release envelope. Attribution is Motion Garden contributors. These four files follow the project's CC BY-NC 4.0 artwork license, with full terms in the root [LICENSE](LICENSE). The generator follows the project's PolyForm Noncommercial 1.0.0 software license. Rights apply to the extent held by contributors.

### CC0 crowd recording

`complete.wav` is a 2.8-second edited excerpt of **Crowd.Yay.Applause.25ppl.Short.wav** by **jessepash**, published on Freesound on 2011-12-28. The author describes approximately 25 people cheering with some applause, recorded indoors with a fairly dry sound on a Zoom H4. The author's page explicitly marks the work CC0. Attribution is retained here for provenance. [Original author page](https://freesound.org/people/jessepash/sounds/139972/)

The recording and its edited excerpt retain **CC0 1.0 Universal** terms. CC0 permits copying, editing and redistribution, including commercial use. [CC0 deed and legal code](https://creativecommons.org/publicdomain/zero/1.0/)

For regeneration, place the linked public HQ MP3 preview locally at `assets/audio-sources/139972_968325-hq.mp3`, 173568 bytes, duration 7.424 seconds. Its SHA-256 is `51a08430d441f5c29fef03b2820f0650179b9b449a965e9beb2b379f14b100f8`. The runtime WAV SHA-256 is `37042ba07156edbea51dab7bf9d0abc16c0900d7f8205e389500d9b91d383bba`. The source was retrieved on 2026-11-18. [Public HQ source file](https://cdn.freesound.org/previews/139/139972_968325-hq.mp3)

Processing uses the source's first 2.8 seconds, mono downmix, resampling to 44100 Hz, a 100 Hz high-pass and 6000 Hz low-pass, DC removal, 35 ms fade-in, 450ms fade-out and peak limiting to 0.23 full scale. The output is signed 16-bit PCM WAV. The local source supports offline reproduction with Python 3 and FFmpeg by running `python3 scripts/generate-audio.py`. The same command regenerates the four original effects and prints all measurements.

### Sound effect measurements

| File | Event | Duration | Peak dBFS | RMS dBFS |
| --- | --- | --- | --- | --- |
| `click.wav` | UI button | 0.13 s | −18.67 | −29.66 |
| `grab.wav` | Carrot grasp | 0.32 s | −16.00 | −27.83 |
| `success.wav` | Carrot pull | 0.78 s | −15.52 | −26.55 |
| `berry.wav` | Accepted three-berry harvest | 0.46 s | −17.82 | −28.66 |
| `complete.wav` | Completed round applause and cheering | 2.80 s | −12.77 | −27.31 |

The five sound-effect files are mono, 44100 Hz, signed 16-bit little-endian PCM, totaling 396238 bytes. Default SFX gain is 0.6. Six-source bounded overlap and a compressor control summed transients. These measurements describe the digital signal. Playback-device volume also affects perceived loudness.

### User-supplied Cantonese voice recordings

The owner supplied the Cantonese recordings for Motion Garden and authorized their processing and game use on 2026-11-20 and 2026-12-23. Speaker and recording method were not separately specified. The recordings retain their applicable rights. The CC0 license for the crowd sound does not extend to these voices.

The [processing manifest](docs/voice-processing.json) lists the 45 runtime files, original filename labels, SHA-256 hashes, trim coordinates, gain and measured levels. The 38 new files include seven retakes. Original recordings remain local in `assets/audio-sources/`. Reproduction with `npm run prepare:voices` requires these selected originals, Python 3 and FFmpeg. Checkout, build, tests and playback use the prepared WAVs.

The 11,202,910 bytes of voice audio are mono 44,100 Hz signed 16-bit PCM. Processing uses a 90 Hz high-pass and 8,500 Hz low-pass filter, adaptive 10 ms activity windows, 80 ms leading and 120 ms trailing padding, and 5 ms and 15 ms fades. Gain targets −20 LUFS within a 20 dB gain limit and 0.65 sample and true peak limits. The outputs measure −24.31 to −19.99 LUFS with true peaks at or below −3.74 dBFS. No spectral denoising was applied.
