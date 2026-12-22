import { One } from 'one'

// ios can keep an app on screen and taking touches as 'inactive' for its whole
// launch, so only the background pauses it.
export function isAppInUse(state = One.AppState.current()) {
  return state !== 'background'
}
