#!/bin/sh
# older daemons exported this pair into the whole session, even across xcode changes.
case ${GIT_EXEC_PATH:-} in
  */Contents/Developer/usr/libexec/git-core|/Library/Developer/CommandLineTools/usr/libexec/git-core)
    if [ "${GIT_TEMPLATE_DIR:-}" = "${GIT_EXEC_PATH%/libexec/git-core}/share/git-core/templates" ]; then
      unset GIT_EXEC_PATH GIT_TEMPLATE_DIR
    fi ;;
esac
usr=/var/db/xcode_select_link/usr
if [ -n "${DEVELOPER_DIR:-}" ] || [ ! -x "$usr/bin/git" ] || [ ! -x "$usr/libexec/git-core/git-remote-https" ]; then
  exec /usr/bin/git "$@"
fi
export GIT_EXEC_PATH="${GIT_EXEC_PATH:-$usr/libexec/git-core}"
export GIT_TEMPLATE_DIR="${GIT_TEMPLATE_DIR:-$usr/share/git-core/templates}"
exec "$usr/bin/git" "$@"
