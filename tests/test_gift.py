import re, zipfile
from services.gift import HOME, pack


def test_the_download_is_the_skill_and_holds_nothing_private(tmp_path):
    kept = (HOME / "insta-team.zip").read_bytes()
    assert pack().read_bytes() == kept, "run: python -m services.gift pack"
    with zipfile.ZipFile(HOME / "insta-team.zip") as z:
        names = z.namelist(); text = "\n".join(z.read(n).decode() for n in names)
    assert "insta-team/SKILL.md" in names and all(n.startswith("insta-team/") for n in names)
    head = re.match(r"---\nname: (.+)\ndescription: (.+)\n---\n", (HOME / "insta-team/SKILL.md").read_text())
    assert head[1] == "insta-team" and len(head[2]) <= 1024
    assert not re.search(r"sk-|\bEAA|\d{8,}:|BOARD_|@gmail|falcon|vercel", text)
    for n in re.findall(r"`(references/\S+?)`", text): assert "insta-team/" + n in names
