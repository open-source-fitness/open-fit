# OpenFit Project Report

## Project Summary

This project, OpenFit, is a open-source, native mobile app for planning and logging workouts. It is built using TypeScript and React Native using [the Expo framework](https://expo.dev/). It aims to provide polished, functional, and useful workout planning and tracking tools for no cost to the user.

## Diagrams

My ERD and Component diagrams can be found in [`docs/architecture.md`](../docs/architecture.md)

## Demo video

<iframe width="640" height="360" frameborder="0" src="https://mega.nz/embed/ZYozEYaA#mEBBpUp0p8nBOamu1hOvdFfSYZ2vhyo17G9eTk154rQ" allowfullscreen ></iframe>


## Key Learnings

There are a few key learnings I got from this project:

1. LLMs are capable of producing good code.
   - The code that GPT-6.2-Sol produced during the course of this project was not perfect, but it was generally good. When bugs and issues were found, they were typically resolved within a few back and forth prompts with the model. With a solid engineering background, LLMs enabled me to make something in this time period that, frankly, I could not have done otherwise.
2. Development speed and implementation understanding are generally at odds, and have an inverse relationship.
   - As mentioned above, AI enabled me to develop something in the ~30 hours spent that I would not be able to normally. The main tradeoff that I noticed for that advanced development speed was understanding the implementation details. I used a tool called [Sphinx](https://sphinx-six-theta.vercel.app/), which is a git hook that asks understanding questions before allowing pushes to a remote branch. While the LLM used to produce these questions was not perfect (sometimes it would ask questions completely unrelated to the changes being pushed), I found that generally I did not know as many answers about the code as I would like.
3. Giving information to AI is easy, but extracting information from AI (succinctly) is not
   - Following my observations described in the last point, I tried repeatedly asking the LLM questions about how it had implemented something to understand the project better. I found that LLMs consistently output "firehose" responses: providing multiple paragraphs of context and diagrams for a question that could be answered in 2-3 sentences. Unless I gave it extremely specific prompts like "only use 2-3 sentences to answer this", it would always default to these firehose answers.
4. LLMs can generate a UI, but tuning and crafting it to a usable state requires human input
   -  I had an LLM generate most of the UI code, but I had to manually test and verify all of it, and iterate on several rounds of adjustments until I got it to a point where I felt good about it. This taught me that LLMs are ultimately similar to the programming languages I compose with: Things that I assumed but didn't state, such as certain UI components I preferred over others, inclusion of animations to make things look smooth, and what data to present in certain areas, were excluded because the LLM didn't get any input about them. I learned that I had to prompt a lot more specifically than I thought when it came to UI design.

## AI Integration and Involvement

I didn't integrate AI into the app directly in any way. I have thought about some potential integrations to allow LLMs to create templates and interact with user data, but for now those features are not planned.

AI was heavily involved in the development of this application. I utilized a few different techniques to make this a more sophisticated effort than simply one-shot vibe coding the application:
- Utilizing popular agent skills used in production level engineering, like [Matt Pocock's skills](https://github.com/mattpocock/skills) and [Addy Osmani's agent skills](https://github.com/addyosmani/agent-skills/tree/main/skills).
- Using Sphinx to quiz my understanding of the code that agents had implemented
- Using agent orchestration tools like Orca, T3 Code, and using the Codex CLI. These tools provided a variety of useful features like creating a new worktree with each thread automatically, and visualizing usage easily.
- Git worktrees to checkout multiple branches at once and parallelize production.

## Motivations

My main motivation for this project was to provide a free alternative to paid workout apps. I feel strongly that exercise is a fundamental pillar of a good life, and tools to track and plan exercise can assist individuals in that effort. While I understand that for-profit software helps provide careers and employment, many workout app subscription plans are overpriced, and good free options simply do not exist. I wanted to create an open-source project that can outlive this semester to put at least one good free option into the workout app space.

## Database Modeling Concepts applications

Concurrency is considered most heavily in the live workout session behavior. All of the data is saved on a local SQLite database. DB transactions were utilized to keep set completions, weight and rep entries, and workout completions as atomic as possible. Each committed DB operation makes an "operation receipt". That way if the service layer never gets a response back from the DB operation, it can check for an operation receipt and initiate a retry if needed.

Authentication and hosting were unnecessary, because all of the data stays on the device. This enables usage without an account or cloud hosting.