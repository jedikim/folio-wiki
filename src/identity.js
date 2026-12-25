export function person(id, displayName) {
  return displayName ? displayName + ' (@' + id + ')' : id
}

export function mention(id, displayName) {
  return displayName ? person(id, displayName) : '@' + id
}
