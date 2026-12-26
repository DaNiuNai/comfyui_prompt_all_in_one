from __future__ import annotations

import asyncio
import os
import threading
from importlib import import_module
from types import ModuleType

from .provider_support import get_provider

PROVIDER_CLASSES: dict[str, tuple[str, str]] = {
    "google": ("google_tanslator", "GoogleTranslator"),
    "microsoft": ("microsoft_translator", "MicrosoftTranslator"),
    "deepl": ("deepl_translator", "DeeplTranslator"),
    "baidu": ("baidu_translator", "BaiduTranslator"),
    "yandex": ("yandex_translator", "YandexTranslator"),
    "youdao": ("youdao_translator", "YoudaoTranslator"),
    "tencent": ("tencent_translator", "TencentTranslator"),
    "myMemory_free": ("mymemory_translator", "MyMemoryTranslator"),
    "myMemory": ("mymemory_translator", "MyMemoryTranslator"),
    "niutrans": ("niutrans_translator", "NiutransTranslator"),
    "caiyun": ("caiyun_translator", "CaiyunTranslator"),
    "volcengine": ("volcengine_translator", "VolcengineTranslator"),
    "iflytekV1": ("iflytekV1_translator", "IflytekV1Translator"),
    "iflytekV2": ("iflytekV2_translator", "IflytekV2Translator"),
}


class ServiceError(RuntimeError):
    pass


_import_lock = threading.Lock()


def _load_translators() -> ModuleType:
    # Suppress the library's IP geolocation on import without changing other extensions' settings.
    with _import_lock:
        key = "translators_default_region"
        temporary = key not in os.environ
        if temporary:
            os.environ[key] = "EN"
        try:
            return import_module("translators")
        finally:
            if temporary:
                os.environ.pop(key, None)


def _translate_sync(texts: list[str], provider: str, from_lang: str, to_lang: str, credentials: dict[str, str]) -> list[str]:
    provider_item = get_provider(provider)
    if provider_item is None:
        raise ServiceError("Unknown translation provider")
    if provider_item.get("type") == "translators":
        try:
            ts = _load_translators()
        except ImportError as exc:
            raise ServiceError("The translators dependency is not installed") from exc
        try:
            translator = provider_item.get("translator")
            options = {}
            if translator == "bing":
                options["if_use_cn_host"] = credentials.get("region", "CN") == "CN"
            source = provider_item.get("support", {}).get(from_lang, from_lang)
            target = provider_item.get("support", {}).get(to_lang, to_lang)
            results: list[str] = []
            for text in texts:
                result = ts.translate_text(
                    text,
                    translator=translator,
                    from_language=source,
                    to_language=target,
                    timeout=30,
                    **options,
                )
                results.append(str(result))
            return results
        except Exception as exc:
            message = str(exc).strip() or exc.__class__.__name__
            raise ServiceError(message[:500]) from exc
    mapping = PROVIDER_CLASSES.get(provider)
    if mapping is None:
        raise ServiceError("Translation provider is not available")
    module_name, class_name = mapping
    try:
        module = import_module(f".legacy_translators.{module_name}", package=__package__)
        translator_class = getattr(module, class_name)
        translator = translator_class()
        translator.set_from_lang(from_lang)
        translator.set_to_lang(to_lang)
        translator.set_api_config(credentials)
        return [str(value) for value in translator.translate_batch(texts)]
    except ServiceError:
        raise
    except Exception as exc:
        message = str(exc).strip() or exc.__class__.__name__
        for key, value in credentials.items():
            if value and key != "region":
                message = message.replace(value, "***")
        raise ServiceError(message[:500]) from exc


async def translate_texts(texts: list[str], provider: str, from_lang: str, to_lang: str, credentials: dict[str, str]) -> list[str]:
    if not texts or len(texts) > 100:
        raise ServiceError("Translate request must contain between 1 and 100 texts")
    if any(not isinstance(text, str) or len(text) > 20_000 for text in texts):
        raise ServiceError("Each translation text must be a string shorter than 20,000 characters")
    return await asyncio.wait_for(
        asyncio.to_thread(_translate_sync, texts, provider, from_lang, to_lang, credentials),
        timeout=90,
    )
