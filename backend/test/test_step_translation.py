from src.ws_message_helpers import extract_l5_instant


class ToolUseBlock:
    def __init__(self, name, input):
        self.name = name
        self.input = input


class AssistantMessage:
    def __init__(self, content):
        self.content = content


def test_extract_l5_instant_keeps_edit_context_and_long_bash_commands():
    long_bash = "python analyze.py \\\n" + " --flag value" * 40
    segment = [
        AssistantMessage([
            ToolUseBlock("Edit", {
                "file_path": "scripts/eda.py",
                "old_string": "df.plot()",
                "new_string": "df.isna().sum(); df.plot()",
                "replace_all": False,
            }),
            ToolUseBlock("Bash", {
                "command": long_bash,
            }),
        ]),
    ]

    result = extract_l5_instant(segment)
    names = [item["name"] for item in result["code_files"]]

    assert "scripts/eda.py (edit)" in names
    assert "Command 1" in names

    edit_entry = next(item for item in result["code_files"] if item["name"] == "scripts/eda.py (edit)")
    bash_entry = next(item for item in result["code_files"] if item["name"] == "Command 1")

    assert "[OLD STRING]\ndf.plot()" in edit_entry["content"]
    assert "[NEW STRING]\ndf.isna().sum(); df.plot()" in edit_entry["content"]
    assert bash_entry["content"] == long_bash
