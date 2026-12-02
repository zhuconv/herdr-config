# Herdr panes on a server, in zsh: the layer (zshrc.zsh) plus what servers need. Loaded by
#  - zdot/.zshrc where the login shell is bash (bashrc.bash hands each Herdr pane to zsh), and
#  - the herdr-shell block at the end of ~/.zshrc where the login shell is zsh (horizon).

# Machine label in the prompt: hc's core name, which is the Mac's name for the machine, where
# this terminal's core runs (its socket is here). Elsewhere, e.g. an idev shell on a compute
# node, the host's own name (c6xx-xxx). bashrc.bash does the same in bash.
() {
  local core=${XDG_STATE_HOME:-$HOME/.local/state}/herdr-core/${${HC_TERMINAL_SOCKET-}:t:r}/core.json
  export HERDR_MACHINE=${HOST%%.*}
  if [[ -S ${HC_TERMINAL_SOCKET-} && -r $core && "$(<$core)" =~ '"name"[[:space:]]*:[[:space:]]*"([^"]+)"' ]]; then
    HERDR_MACHINE=$match[1]
  fi
}

# TACC (Vista, Horizon): home is NFS, /work and /scratch are Lustre.
if [[ $HOST == *.tacc.utexas.edu ]]; then
  # Atuin's history is SQLite, which breaks when two hosts share it over NFS. A compute node
  # (an idev shell) has the login node's home, so Ctrl+R there is zsh's own search.
  [[ $HOST != login* ]] && HERDR_ATUIN=0
  # git status and git diff cost 0.05-0.8 s per prompt in a repo on Lustre: the same prompt
  # without the three modules that run them (git_status, the changed-file count and
  # git_metrics; the branch stays), derived from starship.toml whenever that file changes.
  () {
    local src=$HOME/.config/herdr-shell/starship.toml
    local dst=${XDG_CACHE_HOME:-$HOME/.cache}/herdr-shell/starship-no-git-status.toml
    [[ $dst -nt $src ]] || { mkdir -p ${dst:h} && sed -e '/^\[git_status\]/a disabled = true' \
      -e '/^\[custom\.git_changes\]/a disabled = true' \
      -e '/^\[git_metrics\]/,/^\[/ s/^disabled = false/disabled = true/' $src >| $dst } 2>/dev/null
    [[ -s $dst ]] && HERDR_STARSHIP_CONFIG=$dst
  }
fi

source $HOME/.config/herdr-shell/zshrc.zsh

# The codex wrapper (--no-daemon in hc terminals, so the agent-note hook knows the terminal).
# ~/.bashrc and ~/.zshrc load it too, but a pane handed over from bash reads neither. (hcme is a
# command in ~/.local/bin, from herdr-config's install.sh, so every shell finds it.)
if [[ -f $HOME/.local/share/agent-note/codex.sh ]]; then source $HOME/.local/share/agent-note/codex.sh; fi
# Typort (`typort <file>` opens the file in Typort Desktop on the Mac): its token, which the Mac's
# typort-link keeps in ~/.typort/token here, equal to Typort Desktop's.
if [[ -r $HOME/.typort/token ]]; then export TYPORT_TOKEN=$(<$HOME/.typort/token); fi

# conda's shell function when this zsh lacks it (bash had it): conda.sh defines it without
# running Python. The prompt shows the env, so conda leaves PS1 alone.
if [[ -n ${CONDA_EXE-} && -r ${CONDA_EXE:h:h}/etc/profile.d/conda.sh ]] && ! (( $+functions[conda] )); then
  source ${CONDA_EXE:h:h}/etc/profile.d/conda.sh
fi
if (( $+functions[conda] )); then export CONDA_CHANGEPS1=false; fi
# nvm when this zsh lacks it: loaded on first use (node is on PATH already).
if [[ -s ${NVM_DIR:-$HOME/.nvm}/nvm.sh ]] && ! (( $+functions[nvm] )); then
  nvm() { unfunction nvm; source "${NVM_DIR:-$HOME/.nvm}/nvm.sh"; nvm "$@"; }
fi
# gcloud completion, as in the bash setup.
if [[ -r $HOME/google-cloud-sdk/completion.zsh.inc ]]; then
  source $HOME/google-cloud-sdk/completion.zsh.inc
fi
