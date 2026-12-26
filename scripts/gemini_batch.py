# Batch Gemini text-to-speech (Google AI Studio) for narration. Build machine only: the app stays offline.
# Usage: python scripts/gemini_batch.py <model> <voice> <jobs.json>
#   model      Gemini TTS model, e.g. gemini-2.5-flash-preview-tts (see the model list in AI Studio)
#   voice      prebuilt Gemini voice, e.g. Kore, Leda, Sulafat
#   jobs.json  [{"text": "...", "out": "path/to/file.wav"}, ...]
#
# Needs GEMINI_API_KEY (create one at https://aistudio.google.com/apikey). Standard library only.
# GEMINI_RPM caps requests per minute (default 3, safe for the free tier; raise it on a paid key).
# Jobs that fail after retries are reported and skipped; the caller treats them as missing.
# When the daily quota is used up the batch stops at once; run again the next day to continue.
import base64
import json
import os
import sys
import time
import urllib.error
import urllib.request
import wave

RETRIES = 5
SAMPLE_RATE = 24000  # Gemini returns raw 16-bit mono PCM at 24 kHz

# Steers delivery only; the model is asked to say the text exactly as written.
STYLE = (
    "You are narrating a learning app for children aged 3 to 6. Read the following text aloud "
    "slowly, warmly and very clearly, exactly as written: pronounce every vowel mark (tashkeel) "
    "precisely in Modern Standard Arabic, do not add, skip or change any word, and pause briefly "
    "at each full stop. Text:\n"
)


def progress(i, n):
    if i % 25 == 0 or i == n:
        print(f"  {i}/{n}", flush=True)


def speak(model, voice, text, key):
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    body = {
        "contents": [{"parts": [{"text": STYLE + text}]}],
        "generationConfig": {
            "responseModalities": ["AUDIO"],
            "speechConfig": {"voiceConfig": {"prebuiltVoiceConfig": {"voiceName": voice}}},
        },
    }
    req = urllib.request.Request(
        url,
        data=json.dumps(body).encode("utf-8"),
        method="POST",
        headers={"x-goog-api-key": key, "Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=120) as res:
        data = json.load(res)
    parts = data["candidates"][0]["content"]["parts"]
    pcm = b"".join(base64.b64decode(p["inlineData"]["data"]) for p in parts if "inlineData" in p)
    if not pcm:
        raise RuntimeError("no audio in response")
    return pcm


def write_wav(path, pcm):
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SAMPLE_RATE)
        w.writeframes(pcm)


def main():
    model, voice, jobs_path = sys.argv[1], sys.argv[2], sys.argv[3]
    key = os.environ.get("GEMINI_API_KEY")
    if not key:
        print("  GEMINI_API_KEY is not set (create one at https://aistudio.google.com/apikey)", file=sys.stderr)
        sys.exit(1)
    gap = 60.0 / float(os.environ.get("GEMINI_RPM", "3"))
    with open(jobs_path, encoding="utf-8") as f:
        jobs = json.load(f)
    print(f"  backend: Gemini {model}, voice {voice}, {60 / gap:g} requests/min", flush=True)

    failed = []
    last = 0.0
    out_of_quota = False
    for i, job in enumerate(jobs, 1):
        for attempt in range(1, RETRIES + 1):
            time.sleep(max(0.0, last + gap - time.time()))
            last = time.time()
            try:
                write_wav(job["out"], speak(model, voice, job["text"], key))
                break
            except urllib.error.HTTPError as e:
                body = e.read().decode("utf-8", "replace")
                if e.code == 429 and "PerDay" in body:
                    out_of_quota = True
                    break
                detail = body[:300]
                # 429 = quota / rate limit: wait longer. Other 4xx errors will not fix themselves.
                if (e.code != 429 and 400 <= e.code < 500) or attempt == RETRIES:
                    failed.append((job["text"], f"HTTP {e.code}: {detail}"))
                    break
                time.sleep(20 * attempt if e.code == 429 else 2 * attempt)
            except Exception as e:  # network hiccups or an occasional empty response; retry
                if attempt == RETRIES:
                    failed.append((job["text"], str(e)))
                    break
                time.sleep(2 * attempt)
        if out_of_quota:
            print(f"  daily quota reached after {i - 1} clip(s); run again tomorrow to continue", flush=True)
            break
        progress(i, len(jobs))

    for text, err in failed:
        print(f"  FAILED: {text!r}: {err}", file=sys.stderr)
    if failed:
        print(f"  {len(failed)} line(s) failed; re-run to retry them.", file=sys.stderr)


if __name__ == "__main__":
    main()
