from __future__ import annotations

from pathlib import Path

import pytest

from prompt_all_in_one import group_tags


def write_library(path: Path, name: str) -> None:
    path.write_text(
        f"- name: {name}\n"
        "  groups:\n"
        "    - name: 光线\n"
        "      color: '#78c6ab'\n"
        "      tags:\n"
        "        soft light: 柔光\n"
        "        rim light:\n"
        "    - type: wrap\n",
        encoding="utf-8",
    )


@pytest.fixture
def data_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    monkeypatch.setattr(group_tags, "DATA_DIR", tmp_path)
    write_library(tmp_path / "zh_CN.yaml", "中文")
    write_library(tmp_path / "default.yaml", "English")
    return tmp_path


def names(language: str) -> list[str]:
    return [category["name"] for category in group_tags.load_group_tags(language)]


def test_optional_libraries_follow_the_selected_language(data_dir: Path) -> None:
    assert names("zh") == ["中文"]
    assert names("en") == ["English"]
    write_library(data_dir / "prepend.yaml", "前置")
    assert names("zh") == ["前置", "中文"]
    write_library(data_dir / "append.yaml", "后置")
    assert names("en") == ["前置", "English", "后置"]
    assert names("zh") == ["前置", "中文", "后置"]


def test_custom_replaces_only_the_middle_and_reloads_after_edits(data_dir: Path) -> None:
    write_library(data_dir / "prepend.yaml", "前置")
    write_library(data_dir / "append.yaml", "后置")
    custom = data_dir / "custom.yaml"
    write_library(custom, "自定义")
    assert names("zh") == names("en") == ["前置", "自定义", "后置"]
    groups = group_tags.load_group_tags("zh")[1]["groups"]
    assert groups == [
        {"name": "光线", "color": "#78c6ab", "tags": {"soft light": "柔光", "rim light": None}},
        {"type": "wrap"},
    ]

    write_library(custom, "新分类")
    assert names("zh") == ["前置", "新分类", "后置"]
    custom.unlink()
    assert names("zh") == ["前置", "中文", "后置"]


@pytest.mark.parametrize("content", ["", "  \n", "# 只有注释\n", "[]"])
def test_empty_custom_keeps_builtin_library(data_dir: Path, content: str) -> None:
    (data_dir / "custom.yaml").write_text(content, encoding="utf-8")
    assert names("zh") == ["中文"]
    assert names("en") == ["English"]


@pytest.mark.parametrize("content", ["- name: [", "name: not-a-list", "- name: missing-groups", "- name: broken\n  groups: false"])
def test_invalid_files_do_not_break_other_libraries(data_dir: Path, caplog: pytest.LogCaptureFixture, content: str) -> None:
    (data_dir / "custom.yaml").write_text(content, encoding="utf-8")
    write_library(data_dir / "append.yaml", "后置")
    assert names("zh") == ["中文", "后置"]
    assert "custom.yaml" in caplog.text
