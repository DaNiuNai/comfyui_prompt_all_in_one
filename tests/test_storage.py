from __future__ import annotations

import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest

from prompt_all_in_one.storage import (
    DEFAULT_HOTKEYS,
    MAX_HISTORY,
    StorageError,
    UserStorage,
)


def test_settings_are_allowlisted_and_persisted(tmp_path: Path) -> None:
    storage = UserStorage(tmp_path / "user-a")

    settings = storage.update_settings({"language": "en", "blacklist": ["blurry"]})

    assert settings["language"] == "en"
    assert UserStorage(tmp_path / "user-a").get_settings()["blacklist"] == ["blurry"]
    with pytest.raises(StorageError, match="Unknown settings"):
        storage.update_settings({"api_key": "must-not-be-a-setting"})


def test_default_translation_provider_respects_saved_choice(tmp_path: Path) -> None:
    storage = UserStorage(tmp_path)
    assert storage.get_settings()["translate_provider"] == "alibaba_free"

    storage.update_settings({"translate_provider": "myMemory_free"})
    assert UserStorage(tmp_path).get_settings()["translate_provider"] == "myMemory_free"


def test_default_tag_gestures_match_the_panel_defaults(tmp_path: Path) -> None:
    settings = UserStorage(tmp_path).get_settings()

    assert settings["preserve_translation_case"] is False
    assert settings["auto_translate_on_add"] is True
    assert settings["hotkeys"] == {
        "click": "none",
        "double_click": "edit",
        "right_click": "disable",
        "hover": "extend",
    }


def test_preserve_translation_case_requires_a_boolean(tmp_path: Path) -> None:
    storage = UserStorage(tmp_path)

    assert storage.update_settings({"preserve_translation_case": True})["preserve_translation_case"] is True
    with pytest.raises(StorageError, match="preserve_translation_case must be a boolean"):
        storage.update_settings({"preserve_translation_case": "true"})


def test_auto_translate_on_add_requires_a_boolean(tmp_path: Path) -> None:
    storage = UserStorage(tmp_path)

    assert storage.update_settings({"auto_translate_on_add": False})["auto_translate_on_add"] is False
    with pytest.raises(StorageError, match="auto_translate_on_add must be a boolean"):
        storage.update_settings({"auto_translate_on_add": "false"})


def test_hotkeys_are_deep_merged_and_legacy_keys_are_normalized(tmp_path: Path) -> None:
    storage = UserStorage(tmp_path)

    settings = storage.update_settings(
        {
            "hotkeys": {
                "click": "",
                "dblClick": "edit",
                "rightClick": "disable",
                "unknown": "extend",
            }
        }
    )

    assert settings["hotkeys"] == {
        **DEFAULT_HOTKEYS,
        "click": "none",
        "double_click": "edit",
        "right_click": "disable",
    }

    storage.update_settings({"hotkeys": {"click": "edit"}})
    reloaded = UserStorage(tmp_path).get_settings()["hotkeys"]
    assert reloaded["click"] == "edit"
    assert reloaded["double_click"] == "edit"
    assert reloaded["hover"] == "extend"


def test_hotkeys_must_be_an_object(tmp_path: Path) -> None:
    storage = UserStorage(tmp_path)

    with pytest.raises(StorageError, match="hotkeys must be an object"):
        storage.update_settings({"hotkeys": "edit"})


def test_history_deduplicates_adjacent_prompts_and_enforces_limit(tmp_path: Path) -> None:
    storage = UserStorage(tmp_path)
    first = storage.add_record("history", "positive", "same prompt", ["same prompt"])
    duplicate = storage.add_record("history", "positive", "same prompt", ["same prompt"])

    assert duplicate["id"] == first["id"]

    for index in range(MAX_HISTORY + 5):
        storage.add_record("history", "positive", f"prompt {index}", [f"prompt {index}"])

    records = storage.list_records("history", "positive")
    assert len(records) == MAX_HISTORY
    assert records[-1]["prompt"] == f"prompt {MAX_HISTORY + 4}"


def test_credentials_are_masked_without_changing_safe_fields(tmp_path: Path) -> None:
    storage = UserStorage(tmp_path)
    storage.set_credentials(
        "microsoft",
        {
            "api_key": "secret-value-123",
            "region": "eastasia",
        },
    )

    masked = storage.masked_credentials()["microsoft"]
    assert masked["configured"] is True
    assert masked["values"]["api_key"].startswith("secret")
    assert "value-123" not in masked["values"]["api_key"]
    assert masked["values"]["region"] == "eastasia"


def test_writes_are_valid_json_and_leave_no_temporary_files(tmp_path: Path) -> None:
    storage = UserStorage(tmp_path)
    storage.update_settings({"language": "zh"})

    with (tmp_path / "settings.json").open("r", encoding="utf-8") as handle:
        assert json.load(handle)["language"] == "zh"
    assert not list(tmp_path.glob("*.tmp"))


def test_simultaneous_favorites_from_separate_requests_are_preserved(tmp_path: Path) -> None:
    def favorite(index: int) -> None:
        UserStorage(tmp_path).add_record("favorites", "positive", f"tag {index}", [])

    with ThreadPoolExecutor(6) as executor:
        list(executor.map(favorite, range(24)))
    records = UserStorage(tmp_path).list_records("favorites", "positive")
    assert {item["prompt"] for item in records} == {f"tag {index}" for index in range(24)}


def test_settings_defaults_do_not_leak_between_users(tmp_path: Path) -> None:
    first = UserStorage(tmp_path / "first").get_settings()
    first["active_group"]["categoryIndex"] = 4
    assert UserStorage(tmp_path / "second").get_settings()["active_group"] == {}
