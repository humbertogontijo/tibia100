#!/usr/bin/env bash
# The bazaar data lives on the `data` branch, checked out at data/tibia-bazaar as a git worktree
# (see data/tibia-bazaar/README.md). That branch keeps only its last KEEP commits, so the repository
# doesn't grow with every day's data.
#
#   scripts/data-branch.sh pull [--discard]   set up data/tibia-bazaar, or reset it to origin/data
#   scripts/data-branch.sh push MESSAGE       commit data/tibia-bazaar, keep the last KEEP commits,
#                                             force-push to origin/data, back it up, start the Pages deploy
#
# A push that would leave fewer auction files, or noticeably fewer auction bytes, than origin/data is
# refused: only a scrape adds to auctions/, so shrinking means a broken sync. DATA_PUSH_ALLOW_SHRINK=1
# pushes anyway (after a deliberate cleanup).
set -euo pipefail

KEEP=7
ROOT="$(git rev-parse --show-toplevel)"
DIR="$ROOT/data/tibia-bazaar"
BRANCH=data

pull() {
  local discard=${1:-}
  git -C "$ROOT" fetch --quiet origin "$BRANCH"
  if [ ! -e "$DIR/.git" ]; then
    if [ -e "$DIR" ] && [ -n "$(ls -A "$DIR")" ]; then
      echo "$DIR exists and isn't a worktree of the $BRANCH branch; move it away first." >&2
      exit 1
    fi
    git -C "$ROOT" worktree add --quiet -B "$BRANCH" "$DIR" "origin/$BRANCH"
    echo "data/tibia-bazaar: checked out origin/$BRANCH"
    return
  fi
  # History is rewritten on every push, so commit ids never match origin's: take origin's state,
  # unless this checkout holds something origin doesn't. Its last commit is safe when origin has a
  # commit with the same content (the squash keeps contents, not ids).
  local head_tree unpushed=0 changes
  head_tree=$(git -C "$DIR" rev-parse "HEAD^{tree}")
  # grep without -q reads to the end: stopping early would fail `git log` (SIGPIPE) under pipefail.
  git -C "$DIR" log --format=%T "origin/$BRANCH" | grep -x "$head_tree" >/dev/null || unpushed=1
  changes=$(git -C "$DIR" status --porcelain)
  if [ "$discard" != "--discard" ] && { [ "$unpushed" = 1 ] || [ -n "$changes" ]; }; then
    if [ "$unpushed" = 1 ]; then echo "data/tibia-bazaar's last commit isn't on origin/$BRANCH." >&2; fi
    if [ -n "$changes" ]; then echo "data/tibia-bazaar has $(printf '%s\n' "$changes" | grep -c .) changed file(s)." >&2; fi
    echo "Push them (scripts/data-branch.sh push MESSAGE), or drop them with: scripts/data-branch.sh pull --discard" >&2
    echo "(Files changed only by a site build re-deriving them are safe to drop: the next build re-derives them again.)" >&2
    exit 1
  fi
  git -C "$DIR" checkout --quiet -B "$BRANCH" "origin/$BRANCH"
  git -C "$DIR" reset --quiet --hard "origin/$BRANCH"
  git -C "$DIR" clean --quiet -fd
  echo "data/tibia-bazaar: at origin/$BRANCH ($(git -C "$DIR" log -1 --format='%h %s'))"
}

# Rebuild the last KEEP commits on a new root (the oldest kept commit's tree becomes the root), with
# their messages, authors and dates, and move the branch there. The working tree is unchanged.
squash() {
  local count
  count=$(git -C "$DIR" rev-list --count HEAD)
  [ "$count" -gt "$KEEP" ] || return 0
  local parent="" commit
  for c in $(git -C "$DIR" rev-list --reverse HEAD | tail -n "$KEEP"); do
    commit=$(
      export GIT_AUTHOR_NAME GIT_AUTHOR_EMAIL GIT_AUTHOR_DATE GIT_COMMITTER_NAME GIT_COMMITTER_EMAIL GIT_COMMITTER_DATE
      GIT_AUTHOR_NAME=$(git -C "$DIR" log -1 --format=%an "$c")
      GIT_AUTHOR_EMAIL=$(git -C "$DIR" log -1 --format=%ae "$c")
      GIT_AUTHOR_DATE=$(git -C "$DIR" log -1 --format=%aI "$c")
      GIT_COMMITTER_NAME=$(git -C "$DIR" log -1 --format=%cn "$c")
      GIT_COMMITTER_EMAIL=$(git -C "$DIR" log -1 --format=%ce "$c")
      GIT_COMMITTER_DATE=$(git -C "$DIR" log -1 --format=%cI "$c")
      git -C "$DIR" log -1 --format=%B "$c" | git -C "$DIR" commit-tree "$c^{tree}" ${parent:+-p "$parent"}
    )
    parent=$commit
  done
  git -C "$DIR" reset --quiet --soft "$parent"
  echo "data/tibia-bazaar: kept the last $KEEP of $count commits"
}

# "<files> <bytes>" of auctions/ in a commit.
auction_totals() {
  git -C "$DIR" ls-tree -r -l "$1" -- auctions/ | awk '{ n++; b += $4 } END { printf "%d %d\n", n, b }'
}

# Refuse a push that loses auctions (see the header).
guard_shrink() {
  git -C "$DIR" rev-parse --verify --quiet "refs/remotes/origin/$BRANCH" >/dev/null || return 0
  [ "${DATA_PUSH_ALLOW_SHRINK:-}" = 1 ] && return 0
  local before after
  read -r -a before <<<"$(auction_totals "origin/$BRANCH")"
  read -r -a after <<<"$(auction_totals HEAD)"
  # 1% of slack for bytes: a re-scraped day may encode a little smaller.
  if [ "${after[0]}" -lt "${before[0]}" ] || [ "${after[1]}" -lt $((before[1] - before[1] / 100)) ]; then
    echo "data/tibia-bazaar: refusing to push, auctions/ would shrink against origin/$BRANCH:" >&2
    echo "  files ${before[0]} -> ${after[0]}, bytes ${before[1]} -> ${after[1]}" >&2
    echo "A sync only adds auctions, so this looks like a broken run. Inspect it, then drop it with" >&2
    echo "'scripts/data-branch.sh pull --discard', or push anyway with DATA_PUSH_ALLOW_SHRINK=1." >&2
    exit 1
  fi
}

push() {
  local message=${1:?usage: data-branch.sh push MESSAGE}
  git -C "$DIR" add -A
  if git -C "$DIR" diff --cached --quiet; then
    echo "data/tibia-bazaar: nothing to commit"
  else
    git -C "$DIR" commit --quiet -m "$message"
  fi
  guard_shrink
  squash
  # The lease is what this checkout last fetched: a push someone else made since is never overwritten.
  if git -C "$DIR" rev-parse --verify --quiet "refs/remotes/origin/$BRANCH" >/dev/null; then
    git -C "$DIR" push --quiet --force-with-lease="$BRANCH:origin/$BRANCH" origin "HEAD:refs/heads/$BRANCH"
  else
    git -C "$DIR" push --quiet origin "HEAD:refs/heads/$BRANCH"
  fi
  echo "data/tibia-bazaar: pushed $(git -C "$DIR" log -1 --format='%h %s')"
  # The off-GitHub copy (scripts/data-backup.ts); a failed backup doesn't undo the push.
  bun "$ROOT/scripts/data-backup.ts" backup || echo "Backup failed; retry with: bun run data:backup" >&2
  deploy
}

# A push to the data branch triggers no workflow (the branch has none): the site, built from main
# with this data, is redeployed by starting the Pages workflow on main.
deploy() {
  if command -v gh >/dev/null && gh workflow run pages.yml --ref main >/dev/null 2>&1; then
    echo "Pages deploy started: gh run list --workflow pages.yml --limit 1"
  else
    echo "Couldn't start the Pages deploy (gh missing or not logged in); run: gh workflow run pages.yml --ref main" >&2
  fi
}

case "${1:-}" in
  pull) pull "${2:-}" ;;
  push) push "${2:-}" ;;
  *)
    echo "usage: $0 pull [--discard] | push MESSAGE" >&2
    exit 2
    ;;
esac
