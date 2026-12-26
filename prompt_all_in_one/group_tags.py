from __future__ import annotations

import logging
from functools import lru_cache
from pathlib import Path
from typing import Any

import yaml

DATA_DIR = Path(__file__).with_name("data")
logger = logging.getLogger(__name__)


@lru_cache(maxsize=5)
def _parse_library(content: str) -> list[dict[str, Any]]:
    categories = yaml.safe_load(content)
    if categories is None:
        return []
    if not isinstance(categories, list):
        raise ValueError("Expected a list of categories")
    for category in categories:
        if not isinstance(category, dict) or not isinstance(category.get("name"), str) or not isinstance(category.get("groups"), list):
            raise ValueError("Each category needs a name and a groups list")
        for group in category["groups"]:
            if group == {"type": "wrap"}:
                continue
            if not isinstance(group, dict) or not isinstance(group.get("name"), str) or not isinstance(group.get("tags"), dict):
                raise ValueError("Each group needs a name and a tags mapping")
            if any(not isinstance(key, str) or (value is not None and not isinstance(value, str)) for key, value in group["tags"].items()):
                raise ValueError("Quote non-text tags and translations")
    return categories


def _read_library(filename: str) -> list[dict[str, Any]]:
    try:
        return _parse_library((DATA_DIR / filename).read_text(encoding="utf-8-sig"))
    except FileNotFoundError:
        return []
    except (OSError, UnicodeDecodeError, yaml.YAMLError) as exc:
        logger.warning("Skipping %s: check file access and UTF-8 YAML syntax (%s)", filename, type(exc).__name__)
    except ValueError as exc:
        logger.warning("Skipping %s: %s", filename, exc)
    return []


def load_group_tags(language: str) -> list[dict[str, Any]]:
    before = _read_library("prepend.yaml")
    main = _read_library("custom.yaml")
    if not main and language == "zh":
        main = _read_library("zh_CN.yaml")
    return before + (main or _read_library("default.yaml")) + _read_library("append.yaml")
