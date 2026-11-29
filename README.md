<p align="center">
  <img src="./docs/assets/logo.png" alt="Out Loud" width="120" height="120" />
</p>

<h1 align="center">Out Loud (personal build)</h1>

A personal fork of [Out Loud](https://github.com/light-cloud-com/out-loud), the offline text-to-speech desktop app. For everything about the app itself (features, install, voices, shortcuts, API), see the [original README](https://github.com/light-cloud-com/out-loud#readme).

## How this fork differs

- **Fully offline.** No usage stats, no update checks, no name or email prompt. For new versions, check the original project's Releases page.
- **Lighter on memory.** The voice model unloads after a couple of minutes of no use. The next read takes about a second longer to start.
- **Video-player controls.** Space plays and pauses, ← / → skip 5 seconds, and you can click or drag the progress bar to jump around.
- **Bug fix.** "Read out loud" from the right-click menu speaks the text once, not twice.

## Build it

Needs Node.js 22+ and npm 10+.

```bash
git clone https://github.com/tejush1998/out-loud.git
cd out-loud
npm install
npm run electron-ui:install
npm run electron:build    # app lands in releases/<platform>/
```

## License

PolyForm Noncommercial License 1.0.0: free for any non-commercial use. See [LICENSE](./LICENSE) and [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md).

Required Notice: Copyright Julia Kafarska.

## Credits

All the real work is the original project's. Thank you to:

- **[Julia Kafarska](https://github.com/light-cloud-com/out-loud)**, [Light Cloud Labs](https://labs.light-cloud.com) and the Out Loud contributors, who built the app. If you find it useful, [buy them a coffee](https://buymeacoffee.com/julia_hk).
- [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) (Apache 2.0): the voice model
- [espeak-ng](https://github.com/espeak-ng/espeak-ng): turns text into sounds for the model
- [onnxruntime-node](https://onnxruntime.ai/): runs the model on your computer
