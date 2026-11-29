# epitaph task 4: browser pass (Playwright + axe, production build, /api/scan mocked)
Script: /workspace/qa-tools/epitaph4.mjs. Viewports 1280, 390 and 320 in Night and Daylight; reduced motion at 1280. Axe (wcag2a, 2aa, 21aa, 22aa) run on the yard and with the séance open. Scan mocked with a Vine-style ghost, a ghost whose epitaph is hostile HTML (`<img src=x onerror=...>`), and a living link.
Notes: "sound default off: false" is aria-pressed of the sound toggle (off). In Daylight runs the first Tab lands on the repo tab because the theme button was clicked first, so the skip-link line only counts for Night. The shared report page is not browsed here (it needs Neon); it renders the same GraveCard and Seance, which `tests/epitaph-ui.test.ts` checks.

w1280-night skip link first focus: skip Skip to the scanner
w1280-night sound default off: false
w1280-night last-words label count (evidence open): 2
w1280-night first quote text: “Dear Vine Community, we have placed Vine in an archived state.”
w1280-night living grave has no quote: true
w1280-night hostile: no injected img, not executed: true
w1280-night hostile shown as text: true
w1280-night j/k moves focus between graves: true
w1280-night séance open: true | quote in séance: 1
w1280-night axe violations (séance open): []
w1280-night axe violations (yard): []
w1280-night no horizontal scroll: true
w1280-night page errors: []
w1280-day skip link first focus: tab GitHub repo
w1280-day sound default off: false
w1280-day last-words label count (evidence open): 2
w1280-day first quote text: “Dear Vine Community, we have placed Vine in an archived state.”
w1280-day living grave has no quote: true
w1280-day hostile: no injected img, not executed: true
w1280-day hostile shown as text: true
w1280-day j/k moves focus between graves: true
w1280-day séance open: true | quote in séance: 1
w1280-day axe violations (séance open): []
w1280-day axe violations (yard): []
w1280-day no horizontal scroll: true
w1280-day page errors: []
w390-night skip link first focus: skip Skip to the scanner
w390-night sound default off: false
w390-night last-words label count (evidence open): 2
w390-night first quote text: “Dear Vine Community, we have placed Vine in an archived state.”
w390-night living grave has no quote: true
w390-night hostile: no injected img, not executed: true
w390-night hostile shown as text: true
w390-night j/k moves focus between graves: true
w390-night séance open: true | quote in séance: 1
w390-night axe violations (séance open): []
w390-night axe violations (yard): []
w390-night no horizontal scroll: true
w390-night page errors: []
w390-day skip link first focus: tab GitHub repo
w390-day sound default off: false
w390-day last-words label count (evidence open): 2
w390-day first quote text: “Dear Vine Community, we have placed Vine in an archived state.”
w390-day living grave has no quote: true
w390-day hostile: no injected img, not executed: true
w390-day hostile shown as text: true
w390-day j/k moves focus between graves: true
w390-day séance open: true | quote in séance: 1
w390-day axe violations (séance open): []
w390-day axe violations (yard): []
w390-day no horizontal scroll: true
w390-day page errors: []
w320-night skip link first focus: skip Skip to the scanner
w320-night sound default off: false
w320-night last-words label count (evidence open): 2
w320-night first quote text: “Dear Vine Community, we have placed Vine in an archived state.”
w320-night living grave has no quote: true
w320-night hostile: no injected img, not executed: true
w320-night hostile shown as text: true
w320-night j/k moves focus between graves: true
w320-night séance open: true | quote in séance: 1
w320-night axe violations (séance open): []
w320-night axe violations (yard): []
w320-night no horizontal scroll: true
w320-night page errors: []
w320-day skip link first focus: tab GitHub repo
w320-day sound default off: false
w320-day last-words label count (evidence open): 2
w320-day first quote text: “Dear Vine Community, we have placed Vine in an archived state.”
w320-day living grave has no quote: true
w320-day hostile: no injected img, not executed: true
w320-day hostile shown as text: true
w320-day j/k moves focus between graves: true
w320-day séance open: true | quote in séance: 1
w320-day axe violations (séance open): []
w320-day axe violations (yard): []
w320-day no horizontal scroll: true
w320-day page errors: []
w1280-night-rm skip link first focus: skip Skip to the scanner
w1280-night-rm sound default off: false
w1280-night-rm last-words label count (evidence open): 2
w1280-night-rm first quote text: “Dear Vine Community, we have placed Vine in an archived state.”
w1280-night-rm living grave has no quote: true
w1280-night-rm hostile: no injected img, not executed: true
w1280-night-rm hostile shown as text: true
w1280-night-rm j/k moves focus between graves: true
w1280-night-rm séance open: true | quote in séance: 1
w1280-night-rm axe violations (séance open): []
w1280-night-rm axe violations (yard): []
w1280-night-rm no horizontal scroll: true
w1280-night-rm page errors: []
