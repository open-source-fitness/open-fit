# Home and workout navigation

Expo Router's native tabs show Home, Templates, History, and Settings. Onboarding
and normal launches land on Home. History keeps its existing `/workouts` routes
so existing links continue to work. Pending template mutations and workout
completion continue to block tab selection.

Home lists up to three saved workouts by completion time, newest first. Each
row opens the corresponding detail in History, with the list behind it.

Start workout opens a picker backed by saved templates. Choosing one starts a
SQLite session and opens the existing workout logging screen. When a session
is active, Home and the Templates list offer Resume workout. The template
overview puts a full-width primary Edit Template action above its exercises.
