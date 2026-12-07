# summary

Export GridBuddy grids

# description

Writes one JSON file per GridBuddy grid definition (GBLite__GridBuddySettings__c with Default_Definition__c = true) to <directory>/<object>/<grid name>.json. Each file holds the parsed definition, the saved filters of every user of that grid, and the GBLite__GB_Global_Meta__c records its actions reference.

Without --name or --query, every grid is exported. When several definitions share a grid name, each one is exported, and its file name gets a version suffix (v<Grid_Version>, or the record Name).

Convert the files with "sf gmpkg gridbuddy migrate".

# flags.targetOrg.summary

Target org username/alias

# flags.name.summary

',' List of GridBuddy grid names (GBLite__Grid_Name__c).

# flags.query.summary

SOQL query on GBLite__GridBuddySettings__c that selects the grids to export (definitions or user records). It must return Id.

# flags.directory.summary

Export output directory.

# flags.orgApiVersion.summary

Salesforce API Version

# examples

- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -d "/data/gridbuddy/export"
- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -d "/data/gridbuddy/export" -n "Accounts,Deliverables-Deliveries"
- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -d "/data/gridbuddy/export" -q "SELECT Id FROM GBLite__GridBuddySettings__c WHERE GBLite__Default_Definition__c = true AND LastModifiedDate = LAST_N_DAYS:365"
