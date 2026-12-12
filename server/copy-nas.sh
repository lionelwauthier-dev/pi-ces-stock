#!/usr/bin/env bash
# Execute from Pièces Stock Compose directory, as authorized Linux operator.
set -Eeuo pipefail
umask 077
dc(){ sudo -n docker compose "$@"; }
status(){
 dc exec -T api node -e 'const fs=require("node:fs"),crypto=require("node:crypto");const f="/backups/status-nas.json",tmp=f+"."+crypto.randomBytes(8).toString("hex");fs.writeFileSync(tmp,JSON.stringify({state:process.argv[1],message:process.argv[2],at:new Date().toISOString()})+"\n",{mode:0o600,flag:"wx"});fs.renameSync(tmp,f);' "$1" "$2"
}
trap 'status error "Copie NAS non terminée. Vérifier le montage, la clé et le stockage." || true' ERR
[[ -n "$PIECES_NAS_MOUNT" && -n "$PIECES_NAS_SUBDIR" && -n "$PIECES_GPG_RECIPIENT" ]]
[[ "$PIECES_NAS_MOUNT" = /* && "$PIECES_NAS_SUBDIR" =~ ^[A-Za-z0-9_-]+$ && "$PIECES_GPG_RECIPIENT" =~ ^[A-Fa-f0-9]{40,64}$ ]]
command -v gpg >/dev/null
command -v findmnt >/dev/null
command -v flock >/dev/null
exec 9>"$HOME/.pieces-stock-nas-copy.lock"
flock -n 9
dest="$PIECES_NAS_MOUNT/$PIECES_NAS_SUBDIR"
mounted(){
 [[ "$(findmnt -rn -M "$PIECES_NAS_MOUNT" -o FSTYPE)" =~ ^(cifs|smb3|nfs|nfs4)$ ]] &&
 [[ -d "$dest" && ! -L "$dest" && -f "$dest/.pieces-stock-nas" && ! -L "$dest/.pieces-stock-nas" ]] &&
 [[ "$(cat "$dest/.pieces-stock-nas")" = 'PIECES-STOCK-NAS-V1' ]]
}
mounted
gpg --batch --list-keys "$PIECES_GPG_RECIPIENT" >/dev/null
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
dc exec -T api node -e 'const {makeBackupStore}=require("./server/backups.cjs");const s=makeBackupStore(null,"/backups");for(const x of s.list()){const v=s.checked(x.name);console.log(x.name+" "+v.digest)}' > "$work/list"
[[ -s "$work/list" ]]
count=0
while read -r name digest; do
 [[ "$name" =~ ^[a-zA-Z0-9_-]+\.sqlite$ && "$digest" =~ ^[a-f0-9]{64}$ ]]
 mounted
 target="$dest/$name.$digest.gpg"
 if [[ -e "$target" || -e "$target.sha256" ]]; then
  [[ -f "$target" && ! -L "$target" && -f "$target.sha256" && ! -L "$target.sha256" ]]
  [[ "$(sha256sum "$target" | cut -d' ' -f1)" = "$(cat "$target.sha256")" ]]
  continue
 fi
 dc exec -T api cat "/backups/$name" > "$work/source.sqlite"
 [[ "$(sha256sum "$work/source.sqlite" | cut -d' ' -f1)" = "$digest" ]]
 gpg --batch --no-tty --trust-model always --recipient "$PIECES_GPG_RECIPIENT" --output "$work/copy.gpg" --encrypt "$work/source.sqlite"
 hash=$(sha256sum "$work/copy.gpg" | cut -d' ' -f1)
 mounted
 tmp=$(mktemp "$dest/.pieces-stock-copy.XXXXXXXX")
 cp -- "$work/copy.gpg" "$tmp"
 [[ "$(sha256sum "$tmp" | cut -d' ' -f1)" = "$hash" ]]
 printf '%s\n' "$hash" > "$tmp.sha256"
 mounted
 mv -T --no-clobber -- "$tmp" "$target"
 mv -T --no-clobber -- "$tmp.sha256" "$target.sha256"
 [[ "$(sha256sum "$target" | cut -d' ' -f1)" = "$hash" && "$(cat "$target.sha256")" = "$hash" ]]
 rm -f -- "$tmp" "$tmp.sha256" "$work/source.sqlite" "$work/copy.gpg"
 count=$((count+1))
done < "$work/list"
status ok "$count nouvelle(s) copie(s) chiffrée(s) ; empreintes vérifiées."
echo "COPIE NAS OK"
