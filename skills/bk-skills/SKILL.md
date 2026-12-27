---
name: bk-skills
description: Manage the skills in bhaaratkrishnan/skills. List them, install or update them in this project or globally, and create or improve one from any conversation.
disable-model-invocation: true
---

# bk-skills

The user's own skills live in https://github.com/bhaaratkrishnan/skills. Take the job from their message:

- **List**: what exists, and what is installed here. Also the default when the message names no job; end by asking what they want to do.
- **Install** or **update**: put skills into this project or onto this machine.
- **Write**: create a skill or improve one. Follow [`writing.md`](writing.md).

## List

Run together:

```sh
bunx skills@latest add bhaaratkrishnan/skills --list
bunx skills@latest list --json
bunx skills@latest list -g --json
```

The first shows every skill in the repo. The other two show what is installed in this project and globally; an install belongs to this repo when its `source` is `bhaaratkrishnan/skills`.

Answer with one table covering every skill in the repo: name, what it does in a few words, and where it is installed (project, global, both or neither). The JSON leaves out whether an install is current, so run the update check below when the user asks that.

## Install

1. **Settle which skills.** Match loose names ("the scaffold one") to the list.
2. **Ask where, on every install.** Ask one question that names the skills and offers two choices: this project (show its root path) or the whole machine (every project). If the user's message already named a place, list it first and still ask. Install only after they answer, and only in the place they pick; an answer covers that install alone.
3. **Look for a copy already there** in that scope, using the list commands. Installed from this repo: update it instead. Same name from elsewhere, or with no source: it is a different copy that installing would overwrite, so show the user how it differs and ask.
4. **Install**, from the project root for a project install:

```sh
bunx skills@latest add bhaaratkrishnan/skills --skill <name> <name> -a universal claude-code -y      # this project
bunx skills@latest add bhaaratkrishnan/skills --skill <name> <name> -a universal claude-code -y -g   # this machine
```

Done when the list command for that scope shows each skill with this repo as its source. The CLI can exit 0 after matching nothing, so trust the list, not the exit code.

Tell the user what was installed and where, how to start each one (`/<name>`, or on its own when its description fits), and that a new session may be needed to see it. A project install adds `.agents/skills/`, `.claude/skills/` and `skills-lock.json`; leave committing them to the user.

## Update

```sh
bunx skills@latest check --json         # this project; add -g for this machine
bunx skills@latest update <name> -p -y  # -g instead of -p for this machine
```

Update a skill only where it is already installed. If it is in both places and the user named neither, ask which.

Name the skills from this repo: without names, `update` also updates everyone else's. An update can overwrite edits made to the installed copy. `check` marks those as `modified`, but only for project installs; for a global one, compare it with the repo when this conversation edited it. Offer to move such edits into the repo first through [`writing.md`](writing.md).
