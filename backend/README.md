# Backend

New server code goes here (Python).

`voice_test.py` is a throwaway voice test. Run `python3 voice_test.py`, then open http://localhost:8765

Put the Sarvam key in `.env` in this folder. Never commit that file or share the key.

Live calls for the app: `live.py` (needs Python 3.12).
Set up once: `python3.12 -m venv .venv && .venv/bin/pip install -r requirements.txt`, then `.venv/bin/python live.py`
