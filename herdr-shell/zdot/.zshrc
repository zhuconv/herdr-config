# Herdr panes on a server whose login shell is bash: bashrc.bash handed this pane to zsh, which
# inherits bash's environment but reads no bash files. The server setup is in zserver.zsh.

# One history with bash: zsh reads and appends ~/.bash_history in bash's plain
# format, so Herdr panes and SSH/Warp bash sessions see the same commands.
HISTFILE=$HOME/.bash_history
source $HOME/.config/herdr-shell/zserver.zsh
unsetopt EXTENDED_HISTORY

# Your bash aliases (~/.bashrc's and the system's, e.g. TACC's), which bashrc.bash passes
# along. They win over the layer's ll/la/l/ls/grep of the same name.
if [[ -n ${HERDR_BASH_ALIASES-} ]]; then
  () { local a; for a in ${(f)HERDR_BASH_ALIASES}; do eval "$a" 2>/dev/null; done }
fi
unset HERDR_BASH_ALIASES

# Scripts and nested shells started from here use your normal zsh files again.
unset ZDOTDIR
