"""One JSON object per line on stderr. Events carry ids and counts, never names, numbers or what was said."""
import json
import logging
import sys
import traceback

from loguru import logger

from config import read_env


def _write(message):
    record = message.record
    line = {"time": record["time"].isoformat(), "level": record["level"].name.lower(), "service": "voice", "event": record["message"]}
    line.update(record["extra"])
    if record["exception"]:
        line["error"] = "".join(traceback.format_exception(record["exception"].type, record["exception"].value, None)).strip()[:500]
    sys.stderr.write(json.dumps(line, ensure_ascii=False, default=str) + "\n")


class _Forward(logging.Handler):
    def emit(self, record):
        logger.opt(exception=record.exc_info).log(record.levelname, record.getMessage())


def setup():
    # Debug logs of the voice libraries contain the words spoken, so they are off unless asked for.
    level = (read_env("LOG_LEVEL") or "INFO").upper()
    logger.remove()
    logger.add(_write, level=level, backtrace=False, diagnose=False)
    logging.basicConfig(handlers=[_Forward()], level=level, force=True)
    if level != "DEBUG":
        # These print the network addresses of callers on every connection.
        for name in ("aioice", "aiortc", "httpx"):
            logging.getLogger(name).setLevel(logging.WARNING)


def event(name, level="INFO", **fields):
    logger.bind(**fields).log(level, name)
