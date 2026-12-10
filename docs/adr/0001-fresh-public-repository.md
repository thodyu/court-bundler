# The public repository starts from one clean commit

Court Bundler was built in a private repository, whose commits, issues and pull requests hold the maintainer's personal details and private working notes. Making that repository public would publish all of them for good, and rewriting its history would not hide them, since GitHub keeps each pull request's original commits. So the public repository starts from one reviewed commit, "Court Bundler 0.1.0", and the private one is archived as the record of the build. All later work, issues and releases happen in the public repository, so they are written for outside readers.

## Considered Options

- Make the private repository public as it is. Rejected: it publishes the personal and private material above.
- A new repository with rewritten history. Rejected: the commit messages cite issue numbers, which would point to the wrong issues or to none in a new repository.
