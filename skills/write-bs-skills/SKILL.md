---
name: write-bs-skills
description: Create or improve a skill in the bhaaratkrishnan/skills repo from any conversation, then push it.
disable-model-invocation: true
---

# write-bs-skills

Turn what came up in this conversation into a change to one of the user's own skills, and push it so every machine can pull it.

The repo is https://github.com/bhaaratkrishnan/skills, and its only home on any machine is `~/blueswype/skills`. Skills live in `skills/<name>/`. All work happens in that clone. Copies under `.claude/skills` or `.agents/skills`, global or in a project, are installs of it: edits made there are lost on the next update.

## 1. Get the latest

```sh
repo=~/blueswype/skills
[ -e "$repo" ] || git clone https://github.com/bhaaratkrishnan/skills.git "$repo"
git -C "$repo" remote get-url origin
git -C "$repo" pull --ff-only
git -C "$repo" status --short --branch
```

- **The folder exists but is not this repo**: stop and tell the user.
- **Uncommitted changes or unpushed commits**: they are someone's unfinished work. Leave them as they are and tell the user. If they touch the skill you are about to change, or block the pull, ask how to proceed.

Done when the branch is level with `origin` or the user has decided what to do about the difference.

## 2. Settle the change

List `skills/*/SKILL.md` and pick the target:

- **Improve**: an existing skill covers it. Read all of that skill's files first.
- **Create**: no existing skill covers it.

Take the change from the user's request and from what this conversation showed: corrections the user made, steps that failed, decisions they settled on. If an installed copy was already edited during the conversation, diff it against the repo and carry over the edits that belong to this change.

Ask only when the target or the change is still unclear. Done when you can state the skill and the change in one sentence.

## 3. Write it

Use the `writing-for-agents` skill if it is available. Always:

- **Generalise.** State the rule that would have helped here, for any project. This repo is public, so project names, client details, secrets and machine-specific paths stay out.
- **Edit in place.** Change the line that already covers the point, and remove what the change makes untrue, in every file of the skill.
- **New skill**: `skills/<name>/SKILL.md`, with a `name` that matches the folder and a `description`. Set `disable-model-invocation: true` when only the user will start it. Otherwise write the description as the situations that should trigger it.

## 4. Check it

- `bunx skills@latest add ~/blueswype/skills --list` shows the skill with its description.
- Every script you changed, or whose inputs you changed, has run successfully in an empty temporary folder.
- `git -C ~/blueswype/skills diff`, plus any new files, contains only this change and nothing private.

## 5. Commit and push

Stage only the paths you changed, commit as `<type>(<skill>): <summary>` (for example `feat(project-scaffold): add redis option`), and push. Using this skill is the user's approval to push this change; no need to ask again.

- **Push rejected because the remote moved**: `git pull --rebase`, repeat step 4, push again. If the rebase conflicts, show the user the conflict. Never force-push.
- **No push access on this machine**: keep the commit and ask the user to run `gh auth login`, then `gh auth setup-git`.

Done when `git status --short --branch` no longer shows your commit as ahead of `origin`.

## 6. Report

Tell the user which skill changed, what changed in a sentence or two, and the commit link. Then give the command that brings it to a machine:

- Already installed: `bunx skills@latest update <name>`
- New: `bunx skills@latest add bhaaratkrishnan/skills --skill <name> -g`
