# MVP Retrospective

This is a retrospective on the OpenFit MVP, completed on December 3, 2026. It reviews whether the claims held or not, what the MVP proves, what I'd change, and what's next.

## Claims held or not

These are the claims from my MVP plan:

1. **Technical:** Sessions persist across app closures, making logins infrequent
2. **Need:** A user can create a workout template for desired muscle groups with specific equipment. They can also see images to aid their performance of exercises.
3. **Usability:** An unaided user can navigate from no account to 1 template created in < 3 minutes.

How these claims held up:
1. This is verified by the MVP demo, and is strengthened by the decision to move to local-only storage, completely eliminating the need for logins. See [ADR 0006](./adr/0006-store-training-data-on-device.md)
2. This is also verified in the MVP demo.
3. This claim has **not** been verified by the demo or any other materials. A real user-test needs to be performed to determine if this claim has held with the MVP as it stands

## What the MVP proved

The following claims **are** proved by the MVP:
- The application can function completely offline, without use of an account. Manual tests after implementing the changes described in ADR 0006 proved this
- Templates can be created, updated, loaded, and deleted, and those templates can be instantiated as workout sessions.
- The RepDB images and metadata can be bundled and shipped with the app, so that accessing them does not require internet.

## What I would change

Looking back, there are 3 main things I would change about the MVP process:

- Designed for the local environment in the first place, and I never would have wasted time in the cloud.
- I would have included creating, updating and deleting templates, and starting and stopping workout sessions as part of the setup guide.
- I would have run a live user test to see how easily users could navigate through the app without assistance.

Including these changes from the start would have saved time and given evidence for all three of the MVP claims, rather than just 2 of the 3

## What's next

The next steps include two main categories: improving the MVP and developing V2.

### Improving the MVP

Based on what I've reported in this retrospective, a few major improvements will be made to the MVP:

1. The setup guide will be expanded slightly to include creating a workout template and starting a workout from it. 
2. Live user testing will be performed. 
3. The app will be Developed based on the feedback received from live user testing.

This will get the MVP to a point where it is more polished and it more fully backs the claims that it is trying to make.

### Developing V2

After the MVP improvements have been made, the second version of Open Fit will be developed based on what is described in [the roadmap](./roadmap.md).