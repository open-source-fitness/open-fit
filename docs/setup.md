# Setup

## Prerequisites

- Node.js 24 (`.nvmrc`) and npm. With nvm, run `nvm install` and `nvm use`.
- Expo Go supporting SDK 58 on an iPhone or Android device.
- A computer and phone on the same Wi-Fi network when using Expo Go over LAN.

> **Important:** Running development builds on Expo Go requires a reliable WiFi connection for both the computer and phone. If a reliable connection cannot be found, consider using [simulator/physical device testing](./device-review.md)


## Install and launch

### Installing

Run the following commands:

```sh
git clone https://github.com/open-source-fitness/open-fit.git
cd open-fit
npm ci
```

`npm start` runs `expo start --go` on port 8081 by default. This starts a development server that allow you to run the application through Expo Go without a full app build.

`npm ci` installs the dependencies exactly as they appear in `package-lock.json`. 

### Launching

1. Run `npm start`. You should see something like the following output, followed by a QR Coce:
   ```sh
   > openfit@0.1.0 start
   > expo start --go

   Starting project at ~/../cs301r-os/open-fit
   Starting Metro Bundler

   ```

2. Join the computer's Wi-Fi network. On iPhone, scan the terminal QR code with
   Camera and open in Expo Go; on Android, scan from Expo Go.
3. Allow local network access if prompted. 
4. When finished, stop the server with Ctrl+C.

## Checks

There are 3 main tests to run right off the bat:


```sh
npm run typecheck
npm test
npx expo-doctor
```

`npm run typecheck` ensures that  the Typescript types are correct and the project can be compiled into Javascript. Successful output shows the command info with no output:
```sh
> openfit@0.1.0 typecheck
> tsc --noEmit

```
If typecheck fails, a quick fix is often installing dependencies that have been left out. Run `npm ci` again and try again. If the typecheck still fails after this, investigate and file a [bug report](https://github.com/open-source-fitness/open-fit/issues/new?template=bug_report.md)

`npm test` runs the full Jest test suite. There are currently upwards of 150 automated tests, so running this can take about 30 seconds. When all tests are passing, the output will say so. 
It is possible that some warnings will be displayed even when all tests are passing.

If any tests fail, investigate and if needed, file a [bug report](https://github.com/open-source-fitness/open-fit/issues/new?template=bug_report.md)

`npx expo-doctor` checks Expo dependencies. If all checks pass, it will give a short output:
```sh
20/20 checks passed. No issues detected!
```

If not, it will give a warning like this:
```sh
19/20 checks passed. 1 checks failed. Possible issues detected:
Use the --verbose flag to see more details about passed checks.

✖ Check that packages match versions required by installed Expo SDK

...

5 packages out of date.
Advice:
Use 'npx expo install --check' to review and upgrade your dependencies.
To ignore specific packages, add them to "expo.install.exclude" in package.json. Learn more.
```

Like it suggests, run `npx expo install --check` to check installed package versions against the
project's Expo SDK. That command should give something like this:

```
The following packages should be updated for best compatibility with the installed expo version:
  ...
Your project may not work correctly until you install the expected versions of the packages.
? Fix dependencies? › (Y/n)
```
Enter `Y` and wait for the dependencies to install. Then run `npx expo-doctor` again. This should give a passing output now. If it doesn't, investigate and file an [issue](https://github.com/open-source-fitness/open-fit/issues/new?template=bug_report.md). 

## Frontend structure

This is a brief overview of the frontend architecture:

- `app/`: Defines app screens, tabs, and the React views used
- `src/views/`: React UI code used in the `app/` directory
- `src/viewmodels/`: Business logic for dynamic data like display name, theme, loading/retry, catalog, and template drafts. This is what calls services when persisted data needs to be retrieved.
- `src/models/`:  Defines Typescript types and shared methods for templates, sessions, exercises, snapshots, and validation.
- `src/services/`: Makes DB calls for templates and sessions. Stores sample workout history, bundled RepDB exercise info, and appearance settings.
- `src/theme/`: Shared light/dark colors for different appearance modes.

## Historical backend

Originally this project was using Supabase for cloud hosting, before transitioning to a local-online architecture. See the [historical backend notes](maintainers.md) for information about the former
Supabase workflow and its verification records in Git history.

## Development with real App Builds

To test real app builds rather than development build on Expo Go, follow the steps in the [device review](./device-review.md) documentation
