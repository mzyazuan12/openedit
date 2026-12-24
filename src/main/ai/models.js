"use strict";
// Every model Openedit downloads: where it comes from (Hugging Face, pinned to
// a revision), its size, checksum and licence. Files land in
// <userData>/models/<file>. Nothing here is fetched until a feature needs it.

function hf(repo, revision, file) {
  return `https://huggingface.co/${repo}/resolve/${revision}/${file}`;
}

const WHISPER_CPP_REV = "5359861c739e955e79d9a303bcbc70fb988958b1";

const MODELS = {
  // whisper.cpp GGML weights (OpenAI Whisper, MIT). Multilingual.
  "whisper-base": {
    label: "Whisper base",
    file: "whisper/ggml-base.bin",
    url: hf("ggerganov/whisper.cpp", WHISPER_CPP_REV, "ggml-base.bin"),
    size: 147951465,
    sha256: "60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe",
    license: "MIT",
  },
  "whisper-small": {
    label: "Whisper small",
    file: "whisper/ggml-small.bin",
    url: hf("ggerganov/whisper.cpp", WHISPER_CPP_REV, "ggml-small.bin"),
    size: 487601967,
    sha256: "1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b",
    license: "MIT",
  },
  // MODNet portrait matting (ZHKKKe/MODNet, Apache-2.0), ONNX export by Xenova.
  modnet: {
    label: "MODNet matting",
    file: "modnet/model.onnx",
    url: hf("Xenova/modnet", "fa2fa546052fba4c08921230a26cc69a333fca12", "onnx/model.onnx"),
    size: 25888640,
    sha256: "07c308cf0fc7e6e8b2065a12ed7fc07e1de8febb7dc7839d7b7f15dd66584df9",
    license: "Apache-2.0",
  },
  // YOLOS-tiny COCO object detector (hustvl/yolos-tiny, Apache-2.0), ONNX by Xenova.
  "yolos-tiny": {
    label: "YOLOS-tiny detector",
    file: "yolos-tiny/model.onnx",
    url: hf("Xenova/yolos-tiny", "4c9a10a995f309a4183e74e0f5e9963418e7462d", "onnx/model.onnx"),
    size: 26227993,
    sha256: "0dbdd37573fb6b6ed836aa980ab729c81b659deec900799f37b6a09a57762e88",
    license: "Apache-2.0",
  },
  // HT-Demucs 4-stem separator (facebookresearch/demucs, MIT), single-file ONNX
  // export with the STFT folded into the graph (StemSplitio, MIT).
  htdemucs: {
    label: "HT-Demucs separator",
    file: "htdemucs/htdemucs_fp16weights.onnx",
    url: hf("StemSplitio/htdemucs-onnx", "d54ed9eb60e258ea82131c6ee14578628816456a", "htdemucs_fp16weights.onnx"),
    size: 165612636,
    sha256: "d05c269d0178d2a72ad484b10b11dd370193fc923201c3b27a99f848745db70a",
    license: "MIT",
  },
};

// Models loaded through @huggingface/transformers (downloaded by it into
// <userData>/models/hf with progress forwarded).
const HF_MODELS = {
  kokoro: { id: "onnx-community/Kokoro-82M-v1.0-ONNX", dtype: "fp32", label: "Kokoro voice", approxSize: 330e6, license: "Apache-2.0" },
  whisperOnnx: { id: "onnx-community/whisper-base_timestamped", label: "Whisper base (ONNX)", approxSize: 300e6, license: "Apache-2.0 / MIT (OpenAI Whisper)" },
  whisperOnnxSmall: { id: "onnx-community/whisper-small_timestamped", label: "Whisper small (ONNX)", approxSize: 970e6, license: "Apache-2.0 / MIT (OpenAI Whisper)" },
};

module.exports = { MODELS, HF_MODELS, hf };
