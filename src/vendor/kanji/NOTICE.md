# kanji.json

한자 한 글자의 음독·훈독과 한국어 훈음입니다. 아래 자료에서 필요한 항목만 뽑아 `scripts/build-kanji.cjs`로 만들었습니다(원본을 고친 파생 자료).
`kanji.json`은 KANJIDIC의 조건에 따라 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)으로 배포합니다.

## KANJIDIC — 음독·훈독

This package uses the KANJIDIC dictionary file. This file is the property of the Electronic Dictionary Research and Development Group (EDRDG), and is used in conformance with the Group's licence.

- 라이선스: Creative Commons Attribution-ShareAlike 4.0, https://www.edrdg.org/edrdg/license.html
- 원본 문서: https://www.edrdg.org/wiki/index.php/KANJIDIC_Project
- 사용한 판: 2022-08-23 (Debian/Ubuntu `kanjidic` 패키지, SKIP 코드가 빠진 판)
- 바꾼 점: 음독·훈독만 남기고 이름 읽기·영어 뜻·한국 음·색인 번호는 뺐습니다.

## libhangul hanja.txt — 한국어 훈음

- 원본: https://github.com/libhangul/libhangul (`data/hanja/hanja.txt`, `libhangul-data` 0.1.0+git20230314)
- 바꾼 점: 한 글자 항목에서 음을 최대 두 개, 음마다 첫 새김 하나만 남겼습니다. 주된 음은 같은 파일의 단어 항목에서 많이 쓰이는 순서로 골랐습니다. 옛 뜻이나 오자가 먼저 나오는 글자는 `scripts/hunum-fixes.txt`의 흔한 훈음으로 바꿨습니다.

```text
Copyright (c) 2005,2006 Choe Hwanjin
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice,
   this list of conditions and the following disclaimer.
2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.
3. Neither the name of the author nor the names of its contributors
   may be used to endorse or promote products derived from this software
   without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE
ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE
LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR
CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF
SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS
INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN
CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE)
ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE
POSSIBILITY OF SUCH DAMAGE.
```

## OpenCC — 신자체와 구자체의 대응

- 원본: https://github.com/BYVoid/OpenCC (`JPShinjitaiCharacters.txt`, npm `opencc-data` 1.4.2)
- 라이선스: Apache License 2.0 (전문은 `../kuromoji/LICENSE-2.0.txt`)
- 図처럼 일본 자형으로 쓴 한자를 圖의 훈음에 잇는 데 썼습니다. 표 자체는 들어 있지 않습니다.
