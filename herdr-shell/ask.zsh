# Herdr pane layer: the command line doubles as a quick chat box, as in Warp.
#
# Enter runs a command as usual, but a line that reads as a question goes to
# Claude, and the answer prints right below it. While you type, a pink ✦ in
# front of the line says that Enter will ask Claude.
#
#   asked:  这个报错什么意思 · git 怎么撤销上一次 commit · how do I undo a commit
#   run:    ls -la · git commit -m "修复" · cd 文档 (a folder) · gti status
#
#   ⌘↩ / ^G   ask Claude, whatever the line looks like ("find why the tests fail");
#             Herdr's ⌘↩ sends ^J (keys.json), which is plain Enter where this isn't loaded
#   \cmd …    run it, whatever it looks like ("\mkdir 新文件夹"), or quote the words
#   ask -n    start a new conversation (each shell keeps one until then)
#   ask       this shell's conversation and settings
#
# Claude only answers (herdr-ask runs claude -p --restricted): it reads files
# under the current directory, searches and reads the web, and sees the end of
# this terminal's screen (hc read), so "这个报错什么意思" works after a failed
# command. It can't run commands or change files.
# Settings: HERDR_ASK_MODEL (default sonnet), HERDR_ASK_EFFORT (default Claude's).

[[ -o interactive ]] || return 0

typeset -g _ha_dir=${${(%):-%x}:A:h}
typeset -g _ha_sid= _ha_buf=$'\0' _ha_chat=0
typeset -g _ha_mark=$'✦ '          # ✦, in front of a line Enter will ask about
typeset -g _ha_rh='P0 1 fg=magenta'     # its color (pink in warp-dracula)
# Their free text is a prompt of their own: always run them.
typeset -ga _ha_keep=(ask claude codex agy hcc hcx hcg)
typeset -ga _ha_ops=('|' '||' '&&' ';' '&' '|&' '>' '>>' '<' '<<')

# _ha_runnable <word>: a command, alias, function, keyword, or a path or file.
_ha_runnable() {
  emulate -L zsh
  local c=$1
  [[ $c == ([./~]*|*/*) ]] && return 0
  [[ -e $c ]] && return 0
  [[ $c == ('('|'(('|'{'|'['|'[['|'!') ]] && return 0
  whence -- $c >/dev/null 2>&1
}

# _ha_is_chat <line>: whether Enter should ask Claude about the line.
_ha_is_chat() {
  emulate -L zsh -o extendedglob
  local line=$1
  [[ $line == [[:space:]]# || $line == [[:space:]]#\\* ]] && return 1
  local -a w=( ${=line} )
  local -i i=1
  while [[ $w[i] == [[:IDENT:]]##=* ]]; do (( i++ )); done   # VAR=value cmd
  # An operator stuck to the command ("clear; cat …", "make&& …") still makes it a command line.
  local first=${w[i]%%[;&|<>]*} second=$w[i+1]
  local -i n=$(( $#w - i + 1 )) q=0
  [[ -z $first ]] && return 1
  [[ $line == *[?？][[:space:]]# ]] && q=1
  if _ha_runnable $first; then
    (( $_ha_keep[(Ie)$first] )) && return 1
    # "git 怎么撤销…", "docker 和 podman…": an unquoted Chinese word right after
    # the command, and not a file, makes it a sentence about the command.
    if [[ $second == *[^[:ascii:]]* && $second != [\'\"\$]* \
          && ! -e ${second/#\~/$HOME} ]]; then
      return 0
    fi
    (( q && n >= 3 )) && return 0
    return 1
  fi
  [[ $line == *[^[:ascii:]]* ]] && return 0      # 这个报错什么意思
  (( q && n >= 2 )) && return 0                  # is this safe?
  if (( n >= 3 )); then                          # how do I undo the last commit
    local x
    for x in $w; do (( $_ha_ops[(Ie)$x] )) && return 1; done   # a mistyped command line
    return 0
  fi
  return 1
}

_ha_new() {
  if [[ -r /proc/sys/kernel/random/uuid ]]; then
    _ha_sid=$(</proc/sys/kernel/random/uuid)
  else
    _ha_sid=${(L)$(uuidgen)}
  fi
}

# _ha_ask <question>: answer it below, in this shell's conversation.
_ha_ask() {
  [[ -n $_ha_sid ]] || _ha_new
  local -a a=( --session $_ha_sid --cwd $PWD )
  [[ -n $HC_TERMINAL_ID ]] && a+=( --terminal $HC_TERMINAL_ID )
  command python3 -I $_ha_dir/herdr-ask $a -- $1 </dev/null
}

# The ✦ and plain text (not the red of an unknown command) on a line Enter will
# ask about. The suggestion's gray, which starts at the end of the line, stays.
_ha_redraw() {
  emulate -L zsh
  [[ $CONTEXT == start ]] || return 0
  if [[ $BUFFER != $_ha_buf ]]; then
    _ha_buf=$BUFFER
    _ha_is_chat $BUFFER && _ha_chat=1 || _ha_chat=0
  fi
  local e
  local -a rh=()
  if (( _ha_chat )); then
    PREDISPLAY=$_ha_mark
    for e in $region_highlight; do
      [[ $e == $_ha_rh ]] && continue
      [[ $e == P* || ${e%% *} -ge $#BUFFER ]] && rh+=( $e )
    done
    region_highlight=( $rh $_ha_rh )
  elif [[ -n $PREDISPLAY ]]; then
    PREDISPLAY=
    region_highlight=( ${region_highlight:#$_ha_rh} )
  fi
}

# Ask about the line: it stays on screen with its ✦, the answer prints below,
# and a fresh prompt follows. ↑ brings the question back.
_ha_send() {
  emulate -L zsh -o extendedglob
  # Only on the command line itself: in a continuation (PS2) or vared it's Enter.
  [[ $CONTEXT == start ]] || { zle _ha_orig_accept_line; return }
  local q=$BUFFER
  [[ $q == [[:space:]]# ]] && return 0
  PREDISPLAY=$_ha_mark POSTDISPLAY=
  local e
  local -a rh=()
  for e in $region_highlight; do [[ $e == P* && $e != $_ha_rh ]] && rh+=( $e ); done
  region_highlight=( $rh $_ha_rh )
  zle -R
  print -rs -- $q
  zle -I
  _ha_ask $q
  BUFFER= CURSOR=0 PREDISPLAY= _ha_buf=$'\0'
  region_highlight=( ${region_highlight:#$_ha_rh} )
}

_ha_accept() {
  if [[ $CONTEXT == start ]] && _ha_is_chat $BUFFER; then
    _ha_send
  else
    zle _ha_orig_accept_line -- "$@"
  fi
}

ask() {
  emulate -L zsh
  case $1 in
    -n|--new) _ha_new; print -P '%F{8}A new conversation starts with the next question.%f' ;;
    -h|--help|'')
      print -P "%F{magenta}✦%f Enter asks Claude about a line that reads as a question; ⌘↩ (or ^G) asks about any line."
      print -P "  conversation %F{8}${_ha_sid:-none yet}%f · model %F{8}${HERDR_ASK_MODEL:-sonnet}%f" \
               "· effort %F{8}${HERDR_ASK_EFFORT:-Claude's default}%f"
      print -P "  ask -n: new conversation · \\\\cmd: run a line as a command · rules: ${_ha_dir/#$HOME/~}/ask.zsh" ;;
    *) _ha_ask "$*" ;;
  esac
}

# Wire it in once (sourcing this again changes nothing).
if [[ ${widgets[accept-line]} != user:_ha_accept ]]; then
  zle -A accept-line _ha_orig_accept_line
  zle -N accept-line _ha_accept
fi
zle -N _ha_send
bindkey '^G' _ha_send
bindkey '^J' _ha_send     # ⌘↩ in Herdr (keys.json "cmd-enter": "send:\n")
autoload -Uz add-zle-hook-widget
add-zle-hook-widget line-pre-redraw _ha_redraw
# zsh-autosuggestions wraps every widget; these two must stay as they are.
typeset -ga ZSH_AUTOSUGGEST_IGNORE_WIDGETS
ZSH_AUTOSUGGEST_IGNORE_WIDGETS+=(_ha_orig_accept_line _ha_send)
