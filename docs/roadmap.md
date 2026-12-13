# OpenFit roadmap

OpenFit provides free workout planning and logging for individual users. This
roadmap follows records the minimum viable product (MVP), the planned V2, and 
lists other features that are being investigated for V3. Suggestions for additions
or changes to this roadmap are welcome and can be submitted using a [feature request issue](https://github.com/open-source-fitness/open-fit/issues/new?template=feature_request.md)

## MVP

The MVP lets a user create and reuse workout templates using exercises
from a catalog, start workout sessions using existing templates, and review saved
workout history. It also supports recording exercise maximums and calculating
target weights as percentages of those maximums. These functions are available
without a subscription or payment.

The MVP is scoped to two delivery milestones:

| Milestone                                                                        | Target date       | What a user can do                                                                                                                                                                                                                    |
| -------------------------------------------------------------------------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [M1: Runnable Demo](https://github.com/open-source-fitness/open-fit/milestone/1) | November 18, 2026 | Choose catalog exercises, and create, save, reopen, edit, and delete a workout template with fixed target weights and repetitions.                                                                                                    |
| [M2: MVP](https://github.com/open-source-fitness/open-fit/milestone/2)           | December 2, 2026  | Start a workout from a saved template, record actual weights and repetitions, complete or stop the workout, and review its saved history. Record personal exercise maximums and use percentages to calculate template target weights. |

Templates and workout history must persist across app restarts. Editing or reusing
a template must not alter previously logged workouts. The first milestone covers
the complete template-creation workflow; the second adds the workout-logging
workflow and percentage-based planning.

The MVP is now complete, and the following features reflect where the project will move next.

## Next - P1

These P1 features extend the MVP to V2 once the core planning and logging workflows
are established.

1. **Integrated rest timer.** Add a rest timer to the workout experience. This is next because it improves an existing workflow without introducing a separate product area. It is deferred from the MVP because a timer is not required to record a workout. Contributors can help design the controls, implement the timer, and test it during workout sessions.
2. **Filtering by equipment.** Workout searches can be filtered by equipment type.
3. **Intelligent Weight Adjustment.** Give users a UI for adjusting weight that is different based on the equipment type per exercise and provides standard intervals for that equipment. For example, Barbell exercises will provide options to add common weight plate weights, such as 10, 25, 35, and 45 pounds at a time, to the weight that is logged in a template or set.

V2 is scoped to two delivery milestones:

| Milestone                         | Target date  | What a user can do                                                                                                                              |
| --------------------------------- | ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| M1: Integrated Rest timer and filter by equipment         | Dec 18, 2026 | A user can set a default preferred rest time that will be used in between every completed set, with buttons to quick add or subtract 15 seconds. Also, a user can filter by equipment when searching for exercises  |
| M2: Intelligent Weight Adjustment | Jan 5, 2027  | A user can adjust weights in a more efficient way for exercises of different equipment types   |

## Later - P2

These P2 features are exploratory ideas from the project proposal. They follow the
MVP and P1 improvements because they expand the app from recording user-created
plans into suggesting plans and starting workouts without an existing plan, requiring additional design and validation.

1. **Generate one-off workouts or workout plans.** Help users assemble a one-off workouts
   rather than requiring them to create or select a plan. Generated workouts can then be saved as a new template if desired. This is
   deferred until the exercise catalog and template workflows are established.
   Contributors can help define generation rules and check that generated plans
   use the catalog and fit the existing template model.
3. **Backup and recovery.** Let a user recover their training data after reinstalling the app or replacing a device.
4. **Timed vs repetition-based exercises.** Allow users to differentiate if an exercise will use sets of time intervals, or sets of target reps. Ex: 4 sets of 60 seconds of sit-ups, or 4 sets of 30 sit-ups.
5. **Visual aids for past workout statistics.** Add visualizations of saved workout
   history so users can understand progress over time. This follows basic history
   viewing because the app first needs reliable workout records. Advanced visuals
   are deferred from the MVP, which provides the underlying logs. Contributors
   can help identify useful statistics and build and test their visualizations.

## Long-term ideas - P3

These P3 ideas are derived from user feedback and require extensive planning and design to effectively expand the app's capabilities.

1. **Suggest workouts for fitness goals or sports training.** Explore suggestions tailored to a user's stated goal or sport. This is deferred because the proposal identifies a need for more evidence about what users want from planning. Contributors can help research those needs, define the supported goals, and evaluate suggestions before implementation.
2. **Retroactive/Dynamic Logging.** Users can log information about their workout after the fact, or start a blank session and record as they go, providing more flexibility than following a template.
3. **Adding and substituting exercises during a session.** Users can add more exercises or substitute an exercise during a session if they want to do a longer workout, or if needed equipment is busy
4. **"Minimal mode".** For users who don't want meticulous planning and tracking tools, settings to provide a simplified experience only covering the essentials they want.
5. **Do not recommend/Recommend more often lists.** After one-off generation is made, a user can mark an exercise and have it excluded from all generated workouts or templates, or mark it to have it be suggested more often.
6. **Gamification.** Add achievement and badge collection type features for fitness achievements, such as 100 total workouts, 7 workouts per week, etc.
7. **Home-page improvements.** Including workout tips, resources, or a new exercise to try on the home page to create a richer experience.


## Not planned

These non-goals from the proposal remain outside the current plan. They are
excluded to protect the semester scope and the focus on individual workout
planning and logging. They may be considered for the project later, but not at this time.

- **Nutrition or macro tracking.** This introduces a separate problem area and
  would stretch the project beyond the available build time.
- **Body composition and fitness goal customization.** Automatically prescribing
  workouts, repetitions, or weights using body-profile information such as gender,
  height, and weight is outside the semester scope. The exploratory goal- or
  sport-based suggestions in Later do not commit the project to this broader
  personalization system.
- **Social exercising features.** Friends, followers, workout sharing, comments,
  and cooperative workout logging are excluded because the project prioritizes
  meeting individual users' needs independently.
