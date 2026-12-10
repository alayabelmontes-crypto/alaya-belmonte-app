/**
 * GENERATED from app/src/app/features/applications/form-config.json by scripts/gen-forms.js.
 * Do not edit by hand: change the JSON, then run `node scripts/gen-forms.js`.
 */
var FORM_CONFIG = {
  "version": 1,
  "society": {
    "name": "Alaya Belmonte",
    "blocks": [
      "A",
      "B",
      "C"
    ],
    "floors": 14,
    "flatsPerFloor": 4
  },
  "limits": {
    "filesPerApplication": 3,
    "imageMaxKb": 300,
    "pdfMaxMb": 2
  },
  "types": {
    "maintenance": {
      "label": "Renovation / Repair work",
      "description": "Ask the society before repair, interior or renovation work in your flat.",
      "icon": "construct-outline",
      "workflow": "approval",
      "payment": "notRequired",
      "paymentLabel": "Fee",
      "receipt": {
        "title": "Work permission",
        "showApplicant": true,
        "fields": [
          "workType",
          "startDate",
          "endDate",
          "contractorName"
        ]
      },
      "fields": [
        {
          "key": "workType",
          "label": "Type of work",
          "type": "select",
          "required": true,
          "options": [
            "Interior / Renovation",
            "Plumbing",
            "Electrical",
            "Civil repair",
            "Painting",
            "Other"
          ]
        },
        {
          "key": "description",
          "label": "Describe the work",
          "type": "textarea",
          "required": true,
          "maxLength": 1000
        },
        {
          "key": "startDate",
          "label": "Start date",
          "type": "date",
          "required": true,
          "minDaysFromToday": 0
        },
        {
          "key": "endDate",
          "label": "End date",
          "type": "date",
          "required": true,
          "notBefore": "startDate"
        },
        {
          "key": "contractorName",
          "label": "Contractor name (optional)",
          "type": "text",
          "required": false,
          "maxLength": 80
        },
        {
          "key": "contractorMobile",
          "label": "Contractor mobile (optional)",
          "type": "mobile",
          "required": false
        }
      ],
      "files": [
        {
          "key": "photos",
          "label": "Photos (optional)",
          "accept": [
            "image"
          ],
          "required": false,
          "max": 3
        }
      ]
    },
    "vehicleSticker": {
      "label": "Vehicle sticker",
      "description": "Parking sticker for your two-wheeler or four-wheeler.",
      "icon": "car-outline",
      "workflow": "approval",
      "payment": "optional",
      "paymentLabel": "Sticker fee",
      "receipt": {
        "title": "Vehicle sticker approval",
        "showApplicant": false,
        "fields": [
          "vehicleType",
          "vehicleNumber",
          "makeModel",
          "colour"
        ]
      },
      "fields": [
        {
          "key": "vehicleType",
          "label": "Vehicle type",
          "type": "select",
          "required": true,
          "options": [
            "2-wheeler",
            "4-wheeler"
          ]
        },
        {
          "key": "vehicleNumber",
          "label": "Vehicle number",
          "type": "vehicleNo",
          "required": true,
          "hint": "For example GJ 01 AB 1234 or 22 BH 1234 AB"
        },
        {
          "key": "makeModel",
          "label": "Make and model",
          "type": "text",
          "required": true,
          "maxLength": 60
        },
        {
          "key": "colour",
          "label": "Colour",
          "type": "text",
          "required": true,
          "maxLength": 30
        }
      ],
      "files": [
        {
          "key": "rcBook",
          "label": "RC book",
          "accept": [
            "image",
            "pdf"
          ],
          "required": true,
          "max": 1
        }
      ]
    },
    "rentAgreement": {
      "label": "Rent agreement",
      "description": "Register a tenant for your flat.",
      "icon": "document-text-outline",
      "workflow": "approval",
      "payment": "notRequired",
      "paymentLabel": "Fee",
      "receipt": {
        "title": "Rent agreement approval",
        "showApplicant": true,
        "fields": [
          "tenantName",
          "periodFrom",
          "periodTo"
        ]
      },
      "fields": [
        {
          "key": "tenantName",
          "label": "Tenant name",
          "type": "personName",
          "required": true
        },
        {
          "key": "tenantMobile",
          "label": "Tenant mobile",
          "type": "mobile",
          "required": true
        },
        {
          "key": "tenantEmail",
          "label": "Tenant email (optional)",
          "type": "email",
          "required": false,
          "maxLength": 120
        },
        {
          "key": "periodFrom",
          "label": "Agreement from",
          "type": "date",
          "required": true
        },
        {
          "key": "periodTo",
          "label": "Agreement to",
          "type": "date",
          "required": true,
          "after": "periodFrom"
        }
      ],
      "files": [
        {
          "key": "idProof",
          "label": "Tenant ID proof",
          "accept": [
            "image",
            "pdf"
          ],
          "required": true,
          "max": 1
        },
        {
          "key": "agreement",
          "label": "Rent agreement",
          "accept": [
            "image",
            "pdf"
          ],
          "required": true,
          "max": 1
        }
      ]
    },
    "liftUsage": {
      "label": "Lift usage (shifting)",
      "description": "Book the lift for moving goods in or out.",
      "icon": "swap-vertical-outline",
      "workflow": "approval",
      "payment": "setting:liftDeposit",
      "paymentLabel": "Lift deposit",
      "receipt": {
        "title": "Lift usage permit and deposit receipt",
        "showApplicant": true,
        "fields": [
          "direction",
          "shiftingDate",
          "timeSlot"
        ]
      },
      "fields": [
        {
          "key": "direction",
          "label": "Moving",
          "type": "select",
          "required": true,
          "options": [
            "In",
            "Out"
          ]
        },
        {
          "key": "shiftingDate",
          "label": "Shifting date",
          "type": "date",
          "required": true,
          "minDaysFromToday": 0
        },
        {
          "key": "timeSlot",
          "label": "Time slot",
          "type": "select",
          "required": true,
          "options": [
            "09:00-12:00",
            "12:00-15:00",
            "15:00-18:00",
            "18:00-20:00"
          ]
        },
        {
          "key": "items",
          "label": "Items being moved",
          "type": "textarea",
          "required": true,
          "maxLength": 500
        }
      ],
      "files": []
    },
    "issue": {
      "label": "Society issue / complaint",
      "description": "Report a problem in the society.",
      "icon": "alert-circle-outline",
      "workflow": "issue",
      "payment": "notRequired",
      "paymentLabel": "",
      "receipt": null,
      "fields": [
        {
          "key": "category",
          "label": "Category",
          "type": "select",
          "required": true,
          "options": [
            "Security",
            "Cleanliness",
            "Water",
            "Electricity",
            "Lift",
            "Parking",
            "Garden",
            "Noise",
            "Other"
          ]
        },
        {
          "key": "location",
          "label": "Where?",
          "type": "text",
          "required": true,
          "maxLength": 100
        },
        {
          "key": "description",
          "label": "Describe the problem",
          "type": "textarea",
          "required": true,
          "maxLength": 1000
        }
      ],
      "files": [
        {
          "key": "photos",
          "label": "Photos (up to 3)",
          "accept": [
            "image"
          ],
          "required": false,
          "max": 3
        }
      ]
    }
  }
};
