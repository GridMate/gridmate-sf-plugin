# summary

Import GM - User Grid

# description

Imports the files written by "sf gmpkg usergrid export" or "sf gmpkg gridbuddy migrate". With --directory, the files are read from <directory>/usergrids and, for directories exported before usergrids/ existed, from <directory> and its sub-directories, except the folders of the other commands (userfilters/, filterlinks/, userkanbans/, usercalendars/, gridbuddy/, reports/). A grid found in both places is imported once, from usergrids/, with a warning.

Grids that list related grids are imported last, so their child grids exist.

# flags.targetOrg.summary

Target org username/alias

# flags.file.summary

User Grid file to import.

# flags.directory.summary

Directory to import: an export directory (holding usergrids/), or a directory of User Grid files.

# flags.owner.summary

Username of the owner of every imported User Grid.

# flags.orgApiVersion.summary

Salesforce API Version

# examples

- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -d "/data/export"
- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -d "/data/export" -u admin@acme.com
- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -f "/data/export/usergrids/Opportunity_All_Grid.json"
