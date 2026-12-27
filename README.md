# Skills

My agent skills.

## Install

Start with `bs-skills` on every machine. From any conversation, `/bs-skills` lists the skills in this repo, installs or updates them, and creates or improves them:

```sh
bunx skills@latest add bhaaratkrishnan/skills --skill bs-skills -g
```

To start new projects with my standard setup:

```sh
bunx skills@latest add bhaaratkrishnan/skills --skill project-scaffold -g
```

Any other skill installs the same way, by name. To see them all:

```sh
bunx skills@latest add bhaaratkrishnan/skills --list
```

`-g` installs for every project on the machine. Leave it out to install into the current project only.

## Update

```sh
bunx skills@latest update -g
```

## Push access

`/bs-skills` pushes to this repo when it changes a skill, so log in to GitHub once per machine:

```sh
gh auth login
gh auth setup-git
```
