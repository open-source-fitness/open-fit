# OpenFit architecture

OpenFit is a local-first React Native app. It uses Expo Router for navigation, on-device SQLite for data and the display name, and a bundled RepDB catalog. Templates, workout logging and history, and exercise maximums do not require an account or a backend connection.

## Entity–relationship diagram

This is the logical model of the data the app actually stores. Exercise placements and sets are shown as entities for readability, but they are ordered arrays inside JSON snapshots, not separate SQLite tables. Dashed relationships are associations, not SQL foreign keys.

```mermaid
erDiagram
    direction LR
    WORKOUT_TEMPLATE |o..o{ WORKOUT_SESSION : "source at start"
    WORKOUT_TEMPLATE ||--|{ TEMPLATE_EXERCISE : contains
    TEMPLATE_EXERCISE ||--|{ TEMPLATE_SET : plans
    WORKOUT_SESSION ||--|{ SESSION_EXERCISE : contains
    SESSION_EXERCISE ||--|{ SESSION_SET : logs
    CATALOG_EXERCISE |o..o{ TEMPLATE_EXERCISE : "catalog identity"
    CATALOG_EXERCISE |o..o{ SESSION_EXERCISE : "catalog identity"
    CATALOG_EXERCISE |o..o| EXERCISE_MAXIMUM : "same catalog ID"

    WORKOUT_TEMPLATE {
        string id UK
        integer sequence PK
        string created_at
        string title "in content JSON"
        string description "in content JSON"
    }
    TEMPLATE_EXERCISE {
        string id "placement ID"
        string catalogId
        string name "copied exercise snapshot"
    }
    TEMPLATE_SET {
        integer setNumber
        integer targetReps
        number targetWeight "pounds"
        string targetMode "fixed or percentage"
        number targetPercentage "when applicable"
    }
    WORKOUT_SESSION {
        string id PK
        string start_operation_id UK
        string template_id "source ID, not a foreign key"
        string started_at
        string ended_at "null while active"
        string status "active, completed, or stopped"
        string title "in snapshot JSON"
    }
    SESSION_EXERCISE {
        string id "session placement ID"
        string catalogId
        string name "copied exercise snapshot"
    }
    SESSION_SET {
        integer setNumber
        integer targetReps
        number targetWeight "pounds copied at start"
        integer actualReps "nullable until recorded"
        number actualWeight "nullable until recorded"
        integer version
    }
    CATALOG_EXERCISE {
        string catalogId "namespaced RepDB ID"
        string name
        array primaryMuscles
        array secondaryMuscles
        object equipment
    }
    EXERCISE_MAXIMUM {
        string catalog_id PK
        number pounds
    }
    LOCAL_PROFILE {
        integer id PK "singleton with ID 1"
        string display_name
    }
```

| Data | Storage |
| --- | --- |
| Templates | `workout_templates.content` holds the title, description, exercise placements, and planned sets. |
| Sessions | `workout_sessions.start_snapshot` holds the original title and exercise/set snapshots. `current_snapshot` holds saved progress once a set is changed. A partial unique index allows at most one active session. |
| Exercise maximums | `exercise_maximums` stores one positive weight in pounds per catalog ID. Percentage targets resolve to pounds in templates; an existing session keeps the targets it copied at start. |
| Display name and appearance | `local_profile` holds the installation’s display name. Appearance is stored separately in AsyncStorage, not SQLite. |
| Retry bookkeeping | `template_save_receipts`, `session_set_receipts`, and `exercise_maximum_write_receipts` record operations so they can be retried without being applied twice. `deleted_workout_templates` and `discarded_workout_sessions` keep the IDs needed to reject delayed retries. `session_set_receipts.session_id` is a real SQLite foreign key. |

Starting a session copies exercise details and set targets into a new snapshot with new session placement IDs. Editing or deleting the original template does not rewrite workout session history. Saved exercise details do not require a current catalog match.

## Component diagram

```mermaid
flowchart TD
    User[Workout user] --> Views
    subgraph App[OpenFit mobile app]
        Root[Expo Router root layout] --> Views[React Native views: Templates, Catalog, Workout, History, and Settings]
        Root -. wires providers .-> VMs[ViewModels: drafts, logging and recovery, catalog, display name, and theme]
        Views --> VMs
        VMs --> Models[TypeScript models: validation, targets, and snapshots]
        VMs --> Workout[WorkoutService: SQLite implementation]
        VMs --> Profile[DisplayNameStore]
        VMs --> Catalog[ExerciseCatalogService and RepDB mapper]
        VMs --> Appearance[ThemePreferenceStore]
        Views --> Images[Exercise image resolver]
        Workout --> Models
        Workout --> DB[Local database wrapper: migrations and transactions]
        Profile --> DB
        DB --> SQLite[(On-device SQLite: open-fit.db)]
        Appearance --> Async[(On-device AsyncStorage)]
        Catalog --> Data[Bundled RepDB catalog JSON]
        Images --> Assets[Bundled RepDB WebP illustrations]
    end
```

- The root layout supplies the services to the ViewModels. A missing local display name routes a user to onboarding; saving it unlocks the app tabs.
- The workout service saves whole templates and individual session set changes in SQLite transactions. When an interrupted workout resumes, the app reads the active session and its latest saved progress from SQLite. Completed and stopped sessions are read from the same database.
- The catalog service maps and validates bundled JSON. The image resolver maps recognized RepDB references to bundled assets and can fall back to a URI for other references.

Implementation references: [migrations](../src/services/local-database.ts), [workout service](../src/services/sqlite-workout-service.ts), [workout models](../src/models/workout.ts), [root layout](../app/_layout.tsx), and [native services](../src/services/native-services.ts).
