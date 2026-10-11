-- Picks a port in Chrome's Web Serial chooser and presses Connect, through the macOS accessibility
-- tree. The chooser is browser UI outside the page, so page automation cannot reach it.
--
--   osascript dev/pick-serial-port.applescript usbmodem1504
--
-- Run it after something clicked "Connect over USB" in a real Chrome. The row has to be pressed,
-- not merely marked selected, or the Connect button stays inert.

on act(e, wantedRole, wantedName, depth)
  tell application "System Events"
    try
      if (role of e as text) is wantedRole and (name of e as text) contains wantedName then
        if wantedRole is "AXRow" then
          try
            perform action "AXPress" of e
          on error
            click e
          end try
          set selected of e to true
        else
          click e
        end if
        return true
      end if
    end try
    if depth < 12 then
      try
        repeat with c in UI elements of e
          if my act(c, wantedRole, wantedName, depth + 1) then return true
        end repeat
      end try
    end if
  end tell
  return false
end act

on run argv
  tell application "System Events" to tell process "Google Chrome"
    if not (exists (first window whose name contains "serial port")) then return "no chooser"
    set w to first window whose name contains "serial port"
  end tell
  set picked to act(w, "AXRow", item 1 of argv, 0)
  delay 0.5
  set clicked to act(w, "AXButton", "Connect", 0)
  return "row picked: " & picked & ", connect clicked: " & clicked
end run
