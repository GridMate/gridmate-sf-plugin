/** GM - User Calendar (`gmpkg__xUser_Calendar__c`): files at usercalendars/<Developer Name>.json. */
import { componentDefinition, field, NAME_FIELDS } from '../engine/fieldMapper';

export const USER_CALENDAR = componentDefinition({
  label: 'User Calendar',
  object: 'gmpkg__xUser_Calendar__c',
  folder: 'usercalendars',
  required: ['fullName', 'label'],
  fields: [
    ...NAME_FIELDS,
    field('description', 'Comments'),
    field('customIcon', 'Custom_Icon'),
    field('defaultView', 'Default_View'),
    field('enableUserFilter', 'EndUser_Filter'),
    /** The main activity first, then the extra activities. */
    field('activities', 'Config', 'json'),
  ],
});
