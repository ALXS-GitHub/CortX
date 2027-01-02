# Results of 2027-01-02

Written by `report.py` from `scores.json`: do not edit. What was chosen, and why, is in the [README](README.md).

One person's voice and ears, one computer (Ryzen 7 9800X3D, Radeon RX 9070 XT, Windows 11), 26 phrases: a gap of one point means nothing.

## Dictation, after the fact

Percentage of wrong words, without / with the list of the user's own words when the model takes one. Technical: French phrases full of English technical terms. Speed: seconds of speech heard in a second. Size in MB.

| Model | French | English | Technical | Speed | Size | Licence |
|---|--:|--:|--:|--:|--:|--:|
| Whisper Large v3 Q5 | 3.6 / 1.8 | 1.1 / 1.1 | 6.5 | 32× | 1161 | Apache-2.0 |
| Whisper Large v3 | 3.8 / 1.8 | 1.1 / 1.1 | 7.4 | 32× | 1669 | Apache-2.0 |
| Claude (dictated by hand) | 2.5 | 1.7 | 4.6 | – | – | Anthropic service |
| Whisper Large v3 Turbo q5 | 4.1 / 2.9 | 2.8 / 1.1 | 5.6 | 58× | 574 | MIT |
| Whisper Large v3 Turbo Q8 | 3.6 / 2.9 | 2.8 / 0.6 | 6.5 | 56× | 886 | MIT |
| Cohere Transcribe 2.0 | 2.9 | 1.1 | 7.4 | 73× | 2352 | Apache-2.0 |
| Voxtral Mini 3B | 2.9 / 115.1 | 1.7 / 32.6 | 5.6 | 18× | 5000 | Apache-2.0 |
| GigaAM Multilingual v2 | 3.2 | 2.8 | 6.5 | 28× | 828 | MIT |
| Fluid Speech Pro 0.6B | 3.4 | 2.2 | 6.5 | 135× | 918 | CC-BY-4.0 |
| Parakeet Ultra 0.6B | 3.6 / 3.6 | 2.8 / 2.2 | 9.3 | 167× | 740 | CC-BY-4.0 |
| Cohere Transcribe 2.0 Nano | 3.8 | 1.1 | 5.6 | 126× | 528 | Apache-2.0 |
| VibeVoice ASR (Microsoft) | 5.6 / 3.8 | 4.4 / 2.8 | 11.1 | 5× | 9859 | MIT |
| Orukeet 0.6B | 4.1 / 4.1 | 2.2 / 1.7 | 8.3 | 65× | 740 | CC-BY-SA-4.0 |
| Qwen3-ASR 1.7B | 4.1 / 4.3 | 0.6 / 0.6 | 7.4 | 37× | 2185 | Apache-2.0 |
| Cohere Transcribe (mars 2026) | 4.1 | 2.2 | 9.3 | 62× | 2411 | Apache-2.0 |
| Nemotron Unified 0.6B | 4.5 / 4.5 | 2.8 / 2.8 | 9.3 | 150× | 740 | OpenMDW-1.1 |
| CrisperWhisper 2.0 Large | 5 | 1.7 | 5.6 | 24× | 1716 | recherche, non commerciale |
| Canary 1B v2 | 5.4 | 2.2 | 11.1 | 74× | 1144 | CC-BY-4.0 |
| Confucius4-R2T2 1.7B | 5.6 / 5.4 | 1.1 / 0.6 | 12 | 26× | 2478 | Youdao |
| Voxtral Mini 4B Realtime | 5.9 | 2.2 | 13 | 14× | 3281 | Apache-2.0 |
| TinyASR fr-de 63M | 6.3 | – | 13.9 | 109× | 41 | GPL-3.0 |
| Whisper Medium | 6.5 / 6.3 | 2.2 / 0.6 | 10.2 | 44× | 1534 | MIT |
| Parakeet TDT 0.6B v3 | 7.4 / 7.4 | 3.9 / 3.3 | 12 | 178× | 740 | CC-BY-4.0 |
| Granite Speech 4.1 2B NAR | 7.7 | 3.9 | 14.8 | 100× | 2498 | Apache-2.0 |
| Granite Speech 4.1 2B | 8.6 / 7.7 | 3.3 / 0.6 | 19.4 | 35× | 2560 | Apache-2.0 |
| Qwen3-ASR 0.6B | 9.7 / 8.1 | 2.2 / 19.9 | 14.8 | 58× | 850 | Apache-2.0 |
| LFM3-Audio 2B | 8.1 | 1.1 | 18.5 | 41× | 2150 | Liquid |
| Granite Speech 5.0 2B | 9.9 / 8.6 | 3.3 / 1.7 | 20.4 | 31× | 3297 | Apache-2.0 |
| Nemotron 3.5 Streaming 0.6B | 9.3 / 9 | 5 / 3.9 | 19.4 | 112× | 751 | OpenMDW-1.1 |
| Whisper Small | 14.7 / 11.5 | 4.4 / 1.7 | 17.6 | 88× | 270 | Apache-2.0 |
| Whisper Base | 25.5 / 45.8 | 8.3 / 4.4 | 39.8 | 76× | 148 | MIT |
| Canary 180M Flash | 27.8 | 3.3 | 25.9 | 110× | 218 | CC-BY-4.0 |
| Whisper Tiny | 49.2 / 43.8 | 11 / 9.9 | 61.1 | 130× | 46 | Apache-2.0 |
| Granite Speech 5.0 470M | 71.8 | 6.6 | 71.3 | 240× | 505 | Apache-2.0 |
| Parakeet Unified EN 0.6B | – | 2.8 / 1.7 | – | 187× | 731 | NVIDIA Open Model License |

## Dictation, live

The same, the words being written while one speaks. Word: from the end of a word to the moment it is on screen for good. End: from the end of the recording to the final text.

| Model | French | English | Word | End | Size | Licence |
|---|--:|--:|--:|--:|--:|--:|
| Fluid Speech Pro 0.6B | 3.2 | 2.2 | 2.14 s | 0.05 s | 918 | CC-BY-4.0 |
| Confucius4-R2T2 1.7B | 5.9 / 5.2 | 1.7 / 0.6 | 1.19 s | 0.13 s | 2478 | Youdao |
| Voxtral Mini 4B Realtime | 5.9 | 4.4 | 1.26 s | 0.18 s | 3281 | Apache-2.0 |
| Confucius4-R2T2 0.6B | 9.3 / 7.9 | 0.6 / 1.1 | 1.29 s | 0.09 s | 681 | Youdao |
| Kroko FR (64-L) | 9.9 | – | 1.2 s | 0.08 s | 156 | free community |
| Nemotron 3.5 Streaming 0.6B | 9.9 / 9.9 | 5 / 5 | 0.83 s | 0.1 s | 751 | OpenMDW-1.1 |
| Web Google (Chrome) | 13.2 | 12.2 | – | – | – | Google service |
| Nemotron Unified 0.6B, CortX's setting | 14.4 / 14.4 | 2.8 / 2.8 | 1.53 s | 0.03 s | 740 | OpenMDW-1.1 |
| Nemotron Unified 0.6B, fast setting | 14.9 / 14.9 | 6.1 / 6.1 | 0.65 s | 0.03 s | 740 | OpenMDW-1.1 |
| VibeVoice ASR Streaming 1.5B | 47.9 / 40 | 23.2 / 23.8 | 1.81 s | 0.23 s | 3343 | MIT |

## Voices

Ratings out of 5, given without knowing which voice was speaking. Misheard: percentage of words a dictation model did not recognise. Speed: seconds of speech made in a second, loading included.

| Model | French | English | Misheard fr | Misheard en | Speed | Size | Licence |
|---|--:|--:|--:|--:|--:|--:|--:|
| Gradium Phonon 40M fr | 4.5 | – | 1.6 | – | 20× | 96 | CC BY-NC 4.0 |
| Libra-TTS | 4.5 | 5 | 1.3 | 0 | 3× | 762 | Apache-2.0 |
| Edge TTS (online, free) | 4 | 5 | 2.2 | 0 | 2× | – | Microsoft service |
| NeuTTS Mini 1 | 3 | 2.7 | 1.6 | 0 | 33× | 191 | NeuTTS Open 1.1 |
| Supertonic 3 | 3 | 4 | 0.6 | 0 | 125× | 454 | OpenRAIL-M |
| MagpieTTS 357M (NVIDIA) | 2.5 | 2.7 | 5.4 | 0.9 | 3× | 1562 | NVIDIA Open Model |
| Audio8 TTS Realistic 0.6B | 2 | – | 5.5 | – | 4× | 1429 | Apache-2.0 |
| M5-TTS 50M | 1.5 | 4.3 | 3.2 | 0.9 | 3× | 939 | Apache-2.0 |
| Ming 3.0 TTS 0.5B | 1.5 | 1 | 1.3 | 100 | 3× | 1742 | MIT |
| sanoTTS fr | 1 | – | 4.8 | – | 242× | 6 | MIT / GPL-3.0 |
| Pocket TTS fr (Kyutai) | 1 | – | 8.6 | – | 19× | 134 | CC BY 4.0 |
| MOSS-TTS Nano 100M | 1 | 3.7 | 12.4 | 0.9 | 9× | 193 | Apache-2.0 |
| OmniVoice | 1 | 3.3 | 1.3 | 0 | 8× | 1350 | CC BY-NC |
| Gradium Phonon 40M en | – | – | – | 0.6 | 19× | 96 | CC BY-NC 4.0 |

Ratings of the voices a model comes with, given knowing which one was speaking:

- Libra-TTS: nina 5, aliya 4

Did not run, or too slow for this computer: Kokoro 82M (tts), ZONOS3 Mini (tts), Voxtral Small 24B (Q4) (stt), Nemotron 3.5 Transcribe 30B-A4B (stt).

In the catalog, never tested: Chatterbox Multilingual (tts), CosyVoice 3 (tts), Qwen3-TTS 1.7B (tts), VoxCPM2 2B (tts), FireRedTTS3 (tts), Voxtral 4B TTS (Mistral) (tts), Higgs Audio v3 4B (tts), Web Microsoft (Edge) (live).
