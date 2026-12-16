# summary

Export GM - User Calendars

# description

Writes one file per User Calendar, <directory>/usercalendars/<Developer Name>.json, in the same format as User Grid files. Select the records with --name, --query or both. Without either, every User Calendar is exported.

End-user filters saved on a calendar are User Filters whose grid name is the calendar's Developer Name: export them with "sf gmpkg userfilter export".

# flags.targetOrg.summary

Target org username/alias

# flags.name.summary

',' List of Developer Names of GM - User Calendars.

# flags.query.summary

SOQL query returning the Ids of the GM - User Calendars to export.

# flags.directory.summary

Export output directory.

# flags.orgApiVersion.summary

Salesforce API Version

# examples

- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -d "/data/export"
- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -d "/data/export" -n "Team_Calendar"
- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -d "/data/export" -q "Select Id From gmpkg__xUser_Calendar__c Where Owner.Username = 'admin@acme.com'"
