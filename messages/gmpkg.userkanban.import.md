# summary

Import GM - User Kanban Boards

# description

Imports the files written by "sf gmpkg userkanban export". With --directory, the files are read from <directory>/userkanbans when it exists, otherwise from <directory> and its sub-directories, except the folders of the other commands.

A User Kanban Board whose Developer Name already exists in the org is updated; otherwise it is created, so the import can be run again without creating duplicates. A key left out of a file leaves the field as it is.

The owner is --owner, else the owner in the file, by username. Without either, the User Kanban Board is owned by the user running the import. A User Kanban Board whose owner isn't in the org is not saved.

# flags.targetOrg.summary

Target org username/alias

# flags.file.summary

User Kanban Board file to import.

# flags.directory.summary

Directory to import: an export directory (holding userkanbans/), or a directory of User Kanban Board files.

# flags.owner.summary

Username of the owner of every imported User Kanban Board.

# flags.orgApiVersion.summary

Salesforce API Version

# examples

- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -d "/data/export"
- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -d "/data/export" -u admin@acme.com
- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -f "/data/export/userkanbans/Opportunity_Pipeline_Kanban.json"
