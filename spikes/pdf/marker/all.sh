cd "$(dirname "$0")"
for p in ../inputs/*.pdf; do uv run python run.py "$p" "out/$(basename "$p" .pdf)" --mode fast --disable_ocr; done
