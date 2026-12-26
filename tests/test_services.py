from __future__ import annotations

import sys
from types import ModuleType
from typing import Any

import pytest

from prompt_all_in_one import services
from prompt_all_in_one.provider_support import get_provider


def _translators_provider() -> dict[str, Any]:
    return {
        "type": "translators",
        "translator": "baidu",
        "support": {"zh_CN": "zh", "en_US": "en"},
    }


def test_api_key_alibaba_provider_is_removed_but_free_provider_remains() -> None:
    assert get_provider("alibaba") is None

    free_provider = get_provider("alibaba_free")
    assert free_provider is not None
    assert free_provider["type"] == "translators"
    assert free_provider["translator"] == "alibaba"


def test_translators_error_is_converted_to_service_error(monkeypatch: pytest.MonkeyPatch) -> None:
    fake_translators = ModuleType("translators")

    def translate_text(*args: object, **kwargs: object) -> str:
        raise RuntimeError("upstream response did not contain translation data")

    fake_translators.translate_text = translate_text
    monkeypatch.setitem(sys.modules, "translators", fake_translators)
    monkeypatch.setattr(services, "get_provider", lambda provider: _translators_provider())

    with pytest.raises(services.ServiceError, match="upstream response did not contain translation data"):
        services._translate_sync(["你好"], "baidu", "zh_CN", "en_US", {})


def test_translators_success_preserves_batch_order(monkeypatch: pytest.MonkeyPatch) -> None:
    fake_translators = ModuleType("translators")

    def translate_text(text: str, **kwargs: object) -> str:
        return f"translated:{text}"

    fake_translators.translate_text = translate_text
    monkeypatch.setitem(sys.modules, "translators", fake_translators)
    monkeypatch.setattr(services, "get_provider", lambda provider: _translators_provider())

    assert services._translate_sync(["一", "二"], "baidu", "zh_CN", "en_US", {}) == ["translated:一", "translated:二"]


def test_translator_uses_saved_bing_region(monkeypatch: pytest.MonkeyPatch) -> None:
    fake = ModuleType("translators")
    fake.translate_text = lambda text, **kwargs: str(kwargs["if_use_cn_host"])
    monkeypatch.setitem(sys.modules, "translators", fake)
    monkeypatch.delenv("translators_default_region", raising=False)
    assert services._translate_sync(["一"], "bing_free", "zh_CN", "en_US", {"region": "CN"}) == ["True"]
    assert services._translate_sync(["一"], "bing_free", "zh_CN", "en_US", {"region": "EN"}) == ["False"]


def test_removed_service_is_not_selectable() -> None:
    assert get_provider("openai") is None
