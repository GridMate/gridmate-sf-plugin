# summary

Import GM - Quick Filter Links

# description

Imports the files written by "sf gmpkg filterlink export". With --directory, the files are read from <directory>/filterlinks when it exists, otherwise from <directory> and its sub-directories, except the folders of the other commands.

Each link's User Filter must already be in the org: import User Filters first ("sf gmpkg userfilter import"). It is found by name, object, grid name and value, and its Id becomes the link's target. A link whose User Filter isn't found is skipped, with a warning.

A link that already exists with the same object, grid, User Filter and owner is updated (name and auto-refresh setting); otherwise it is created, so the import can be run again without creating duplicates. A link whose grid doesn't exist in the org is imported anyway, with a warning.

The owner is --owner, else the owner in the file, by username. Without either, the link is owned by the user running the import. A link whose owner isn't in the org is not saved.

# flags.targetOrg.summary

Target org username/alias

# flags.file.summary

Quick Filter Link file to import.

# flags.directory.summary

Directory to import: an export directory (holding filterlinks/), or a directory of Quick Filter Link files.

# flags.owner.summary

Username of the owner of every imported Quick Filter Link.

# flags.orgApiVersion.summary

Salesforce API Version

# examples

- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -d "/data/export"
- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -d "/data/export" -u admin@acme.com
- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -f "/data/export/filterlinks/Opportunity.Opportunity_All_Grid.Open.json"
