# summary

Import GM - User Calendars

# description

Imports the files written by "sf gmpkg usercalendar export". With --directory, the files are read from <directory>/usercalendars when it exists, otherwise from <directory> and its sub-directories, except the folders of the other commands.

A User Calendar whose Developer Name already exists in the org is updated; otherwise it is created, so the import can be run again without creating duplicates. A key left out of a file leaves the field as it is.

The owner is --owner, else the owner in the file, by username. Without either, the User Calendar is owned by the user running the import. A User Calendar whose owner isn't in the org is not saved.

# flags.targetOrg.summary

Target org username/alias

# flags.file.summary

User Calendar file to import.

# flags.directory.summary

Directory to import: an export directory (holding usercalendars/), or a directory of User Calendar files.

# flags.owner.summary

Username of the owner of every imported User Calendar.

# flags.orgApiVersion.summary

Salesforce API Version

# examples

- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -d "/data/export"
- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -d "/data/export" -u admin@acme.com
- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -f "/data/export/usercalendars/Team_Calendar.json"
