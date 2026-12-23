# OpenFit operating costs at 10,000 users

## Store distribution

OpenFit's estimated direct cash cost is **$124 USD in the first year and $99 USD per year after that** for a free app distributed through the Apple App Store and Google Play. The estimate assumes new developer accounts, store-delivered releases, and local builds on existing hardware or within Expo's free build quota. Taxes, labor, support, and hardware are outside the estimate.

Apple includes hosting and bandwidth for free apps in its membership. Google's service fee applies to paid apps and digital goods. [Apple Developer Program benefits](https://developer.apple.com/programs/) · [Google Play service fees](https://support.google.com/googleplay/android-developer/answer/11131145?hl=en)

| Expense | First year | Later years | Basis |
| --- | ---: | ---: | --- |
| Apple Developer Program | $99 | $99 per year | [Apple enrollment pricing](https://developer.apple.com/help/account/membership/program-enrollment/) |
| Google Play Console | $25 | $0 | [Google Play one-time registration fee](https://support.google.com/googleplay/android-developer/answer/6112435?hl=en) |
| App runtime infrastructure | $0 | $0 | [On-device storage decision](../docs/adr/0006-store-training-data-on-device.md) and [native service configuration](../src/services/native-services.ts) |

The native app keeps profiles, templates, workout sessions, and exercise maximums in SQLite on the device. Store binaries include the RepDB exercise catalog and its illustrations. Ordinary app use needs no project-operated API, authentication service, hosted database, or image delivery service. Moving from 10,000 installs to 10,000 monthly active users therefore leaves the runtime budget unchanged. Backup and recovery are deferred and would need a separate estimate once their design is known. [Catalog service](../src/services/exercise-catalog-service.ts) · [Image resolution](../src/services/exercise-image-source.ts) · [Roadmap](../docs/roadmap.md)

An eligible nonprofit, accredited educational institution, or government entity can apply to waive Apple's annual fee. Approval would lower the store fees to $25 in the first year and $0 in later years. [Apple fee waiver requirements](https://developer.apple.com/help/account/membership/fee-waivers/)

## Optional Expo services

- **Cloud builds.** Expo Free includes 15 Android and 15 iOS builds per month in a low-priority queue. Starter costs $19 per month and includes $45 in build credits with a high-priority queue. Build usage depends on release and testing frequency. [Expo pricing](https://expo.dev/pricing)
- **Over-the-air updates.** The repo has no checked-in Expo Update configuration. If enabled, Starter would cost **$54 in a month when 10,000 unique installations download an update** before bandwidth or build overages. The $19 subscription covers 3,000 updated installations, and the remaining 7,000 cost $0.005 each. The resulting bandwidth allowance is about 373.44 GiB for that month (100 GiB base plus 40 MiB per extra updated installation). Extra bandwidth is $0.10 per GiB. One 5 MiB download per installation would consume about 48.83 GiB. Expo counts each installation once per billing period, while data transferred grows with the number and size of downloaded updates. [Expo pricing](https://expo.dev/pricing) · [Expo usage-based billing](https://docs.expo.dev/billing/usage-based-pricing/) · [Expo bandwidth estimation](https://docs.expo.dev/eas-update/estimate-bandwidth/)
