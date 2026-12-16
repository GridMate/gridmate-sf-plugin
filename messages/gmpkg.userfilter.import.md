# summary

Import GM - User Filters

# description

Imports the files written by "sf gmpkg userfilter export" (or "sf gmpkg gridbuddy migrate-userfilters"). With --directory, the files are read from <directory>/userfilters when it exists, otherwise from <directory> and its sub-directories, except the folders of the other commands.

A User Filter that already exists with the same name, object, grid name and value is updated (description and owner); otherwise it is created, so the import can be run again without creating duplicates. A User Filter whose grid doesn't exist in the org is imported anyway, with a warning; global User Filters (no grid name) aren't checked.

The owner is --owner, else the owner in the file, by username. Without either, the User Filter is owned by the user running the import. A User Filter whose owner isn't in the org is not saved.

Import User Filters before the Quick Filter Links that point to them ("sf gmpkg filterlink import").

# flags.targetOrg.summary

Target org username/alias

# flags.file.summary

User Filter file to import.

# flags.directory.summary

Directory to import: an export directory (holding userfilters/), or a directory of User Filter files.

# flags.owner.summary

Username of the owner of every imported User Filter.

# flags.orgApiVersion.summary

Salesforce API Version

# examples

- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -d "/data/export"
- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -d "/data/export" -u admin@acme.com
- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -f "/data/export/userfilters/Opportunity.Opportunity_All_Grid.Open.json"
