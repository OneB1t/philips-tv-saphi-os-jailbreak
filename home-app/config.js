/* Public defaults. Copy to config.local.js for personal settings; that file
   is ignored by Git and is embedded instead of this file at build/install time. */
var HomeConfig = {
    utcOffsetMinutes: 0, // Clock defaults to UTC. Set a fixed local offset.
    language: 'en', // 'en' or 'cs'; see text.js.
    clock24: false, // true shows 14:05 instead of 2:05 PM.
    summerTime: null, // 'EU' adds an hour from the last Sunday in March to October.
    prayers: {
        enabled: false, // No calendar requests until explicitly configured.
        latitude: null,
        longitude: null,
        timezone: 'UTC',
        method: 3,
        location: 'Your location',
        region: '',
        source: 'AlAdhan'
    }
};
