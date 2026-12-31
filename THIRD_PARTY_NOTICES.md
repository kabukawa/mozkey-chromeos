# Third-party notices

This extension is unofficial. It is not a Google or Mozkey distribution.

## Mozkey and Mozc

The conversion engine is built from [koyasi777/mozkey](https://github.com/koyasi777/mozkey) commit `a8b3c1b8f8da2aa7df9506ff98515e49453e33fe`, a BSD-3-Clause fork of [google/mozc](https://github.com/google/mozc).

Mozc:
```
Copyright 2010-2018, Google Inc.
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are
met:

  * Redistributions of source code must retain the above copyright
    notice, this list of conditions and the following disclaimer.
  * Redistributions in binary form must reproduce the above
    copyright notice, this list of conditions and the following disclaimer
    in the documentation and/or other materials provided with the
    distribution.
  * Neither the name of Google Inc. nor the names of its
    contributors may be used to endorse or promote products derived from
    this software without specific prior written permission.
```

Mozkey contributions:
```
Copyright 2026 Mozkey contributors.
All rights reserved.
```
The Mozkey BSD-3-Clause text is the same three conditions as above, with the Mozkey copyright holder.

## Dictionary

`mozc.data` is generated from Mozkey's OSS dictionary sources:

- `src/data/dictionary_oss/`
- `src/data/dictionary_manual/`
- the checked-in sample dictionary `src/data/dictionary_koyasi/sample/mozcdic-ut-sample.txt`

The desktop Mozkey `daily` profile is not bundled. That profile is generated from external dictionaries that are not stored in the Mozkey git tree.

IPAdic / NAIST:
```
Copyright 2000, 2001, 2002, 2003 Nara Institute of Science
and Technology.  All Rights Reserved.

Use, reproduction, and distribution of this software is permitted.
Any copy of this software, whether in its original form or modified,
must include both the above copyright notice and the following
paragraphs.

Nara Institute of Science and Technology (NAIST),
the copyright holders, disclaims all warranties with regard to this
software, including all implied warranties of merchantability and
fitness, in no event shall NAIST be liable for
any special, indirect or consequential damages or any damages
whatsoever resulting from loss of use, data or profits, whether in an
action of contract, negligence or other tortuous action, arising out
of or in connection with the use or performance of this software.
```

A large portion of the dictionary entries originate from ICOT Free Software. ICOT provides the program without warranty. The full ICOT notice is in Mozkey `src/data/dictionary_oss/README.txt` and in the Mozkey `LICENSE` file.

Okinawa dictionary data is public domain.

## nagamochi

The prototype bundles `nagamochi-v1-stage2` Q5_K_M from [Miwa-Keita/nagamochi-v1-stage2-gguf](https://huggingface.co/Miwa-Keita/nagamochi-v1-stage2-gguf) revision `f8c94fb3efe4915b21dddf8bdeafd3a27682d8d4`.

- Model weights: Apache License 2.0
- Tokenizer embedded in the GGUF: CC BY-SA 4.0, derived from [ku-nlp/gpt2-small-japanese-char](https://huggingface.co/ku-nlp/gpt2-small-japanese-char/tree/f1623eb5e26cee239d8fc5a661c48482811b3dbb)
- SHA-256: `bac5d6a0e9dd3a110c51b242eb9239f278e1bf8a5747a8611de8b0af9743c05c`

The full license text is the `LICENSE` file published with that model.

## llama.cpp

Inference uses [ggml-org/llama.cpp](https://github.com/ggml-org/llama.cpp) commit `43f93ee8f1614e5d9b8af3ffa3be8af5c21d8100`, compiled to WebAssembly. llama.cpp is MIT licensed.

## Other libraries linked into the WebAssembly module

The Emscripten build links Mozkey's Bazel dependencies, including Abseil, Protocol Buffers, and zlib. Their licenses are the licenses published by those projects. This notice does not replace them.
