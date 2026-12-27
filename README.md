# Skills

My agent skills.

## Install

Start with `write-bs-skills` on every machine. It creates and improves the skills in this repo from any conversation:

```sh
bunx skills@latest add bhaaratkrishnan/skills --skill write-bs-skills -g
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

`write-bs-skills` pushes to this repo, so log in to GitHub once per machine:

```sh
gh auth login
gh auth setup-git
```
